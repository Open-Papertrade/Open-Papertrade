"""
The AI model a person connects to their account.

A person picks a provider, names a model and gives their own API key. The key
is encrypted before it is stored, with a key derived from the server's
SECRET_KEY, and is only ever decrypted here, to call the provider. It is never
sent back to the browser.

Local models (Ollama, LM Studio and other servers on the same machine) take an
address instead of a key. Letting anyone type an address would let them make
the server call machines on its own network, so local models are offered only
where that is the point: the desktop app, development, or a server that sets
ALLOW_LOCAL_MODELS=true.
"""
from __future__ import annotations

import os
from dataclasses import dataclass
from urllib.parse import urlparse

from django.conf import settings

from filings.services.llm import BaseLLMProvider

from . import crypto
from .models import ModelConnection

REQUEST_TIMEOUT_SECONDS = 60


@dataclass(frozen=True)
class ProviderInfo:
    id: str
    name: str
    example_model: str      # shown as a hint; any model the provider offers can be typed
    local: bool = False     # runs on the person's own machine: an address, no key
    default_url: str = ''
    key_help: str = ''


PROVIDERS = {
    info.id: info for info in (
        ProviderInfo('openrouter', 'OpenRouter', 'openai/gpt-4o-mini',
                     key_help='One key for models from many companies. openrouter.ai/keys'),
        ProviderInfo('anthropic', 'Anthropic', 'claude-sonnet-5-5', key_help='console.anthropic.com'),
        ProviderInfo('openai', 'OpenAI', 'gpt-4o-mini', key_help='platform.openai.com/api-keys'),
        ProviderInfo('mistral', 'Mistral', 'mistral-small-latest', key_help='console.mistral.ai'),
        ProviderInfo('ollama', 'Ollama (on this computer)', 'llama3.1:8b', local=True,
                     default_url='http://localhost:11434'),
        ProviderInfo('local', 'LM Studio or another local server', 'local-model', local=True,
                     default_url='http://localhost:1234/v1'),
    )
}


class ModelConnectionError(Exception):
    """A connection can't be saved or used. The message is written for the person."""


def local_models_allowed() -> bool:
    return bool(
        settings.DEBUG
        or getattr(settings, 'SELF_HOSTED', False)
        or os.getenv('ALLOW_LOCAL_MODELS', '').lower() == 'true'
    )


def offered_providers() -> list[dict]:
    """The providers this server lets people connect."""
    return [
        {'id': p.id, 'name': p.name, 'exampleModel': p.example_model, 'local': p.local,
         'defaultUrl': p.default_url, 'keyHelp': p.key_help}
        for p in PROVIDERS.values() if not p.local or local_models_allowed()
    ]


# ---------------------------------------------------------------------------
# The stored key
# ---------------------------------------------------------------------------


KEY_PURPOSE = 'model-connection'


def encrypt_key(api_key: str) -> str:
    return crypto.encrypt(api_key, KEY_PURPOSE)


def decrypt_key(stored: str) -> str:
    """The API key, or ModelConnectionError when it can't be read (the server's SECRET_KEY changed)."""
    try:
        return crypto.decrypt(stored, KEY_PURPOSE)
    except crypto.SecretUnreadable:
        raise ModelConnectionError(
            'Your saved API key can no longer be read. Enter it again under Account, AI model.') from None


# ---------------------------------------------------------------------------
# Saving and using a connection
# ---------------------------------------------------------------------------


def _clean_url(raw: str, provider: ProviderInfo) -> str:
    url = (raw or '').strip() or provider.default_url
    parsed = urlparse(url)
    if parsed.scheme not in ('http', 'https') or not parsed.hostname:
        raise ModelConnectionError('The address must start with http:// or https://.')
    return url.rstrip('/')[:300]


def save_connection(user, provider_id: str, model: str, api_key: str | None, base_url: str = '') -> ModelConnection:
    """Create or replace the person's connection.

    `api_key` None keeps the key already saved, when the provider is unchanged;
    a hosted provider must end up with a key.
    """
    provider = PROVIDERS.get(str(provider_id or '').lower())
    if provider is None or (provider.local and not local_models_allowed()):
        raise ModelConnectionError('Choose one of the listed providers.')
    model = str(model or '').strip()
    if not model or len(model) > 120:
        raise ModelConnectionError('Enter the name of the model to use.')

    existing = ModelConnection.objects.filter(user=user).first()
    encrypted, hint = '', ''
    if api_key is not None and str(api_key).strip():
        key = str(api_key).strip()
        if len(key) > 500:
            raise ModelConnectionError('That API key is too long.')
        encrypted, hint = encrypt_key(key), key[-4:]
    elif api_key is None and existing is not None and existing.provider == provider.id:
        encrypted, hint = existing.api_key_encrypted, existing.key_hint
    if not provider.local and not encrypted:
        raise ModelConnectionError(f'Enter your {provider.name} API key.')

    connection, _ = ModelConnection.objects.update_or_create(user=user, defaults={
        'provider': provider.id,
        'model': model,
        'base_url': _clean_url(base_url, provider) if provider.local else '',
        'api_key_encrypted': encrypted,
        'key_hint': hint,
    })
    return connection


def provider_for(connection: ModelConnection) -> BaseLLMProvider:
    """The client for a connection, using the person's own key and never the server's."""
    info = PROVIDERS.get(connection.provider)
    if info is None or (info.local and not local_models_allowed()):
        raise ModelConnectionError('This provider is no longer available. Connect a model again.')
    key = decrypt_key(connection.api_key_encrypted)
    if not info.local and not key:
        raise ModelConnectionError('No API key is saved. Enter it under Account, AI model.')

    if info.id == 'anthropic':
        from filings.services.llm.anthropic_provider import AnthropicProvider
        provider = AnthropicProvider(api_key=key, model=connection.model)
    elif info.id == 'openai':
        from filings.services.llm.openai_provider import OpenAIProvider
        provider = OpenAIProvider(api_key=key, model=connection.model)
    elif info.id == 'openrouter':
        from filings.services.llm.openrouter_provider import OpenRouterProvider
        provider = OpenRouterProvider(api_key=key, model=connection.model)
    elif info.id == 'mistral':
        from filings.services.llm.mistral_provider import MistralProvider
        provider = MistralProvider(api_key=key, model=connection.model)
    elif info.id == 'ollama':
        from filings.services.llm.ollama_provider import OllamaProvider
        provider = OllamaProvider(model=connection.model)
        provider.base_url = connection.base_url or info.default_url
    else:
        from filings.services.llm.local_provider import LocalOpenAIProvider
        provider = LocalOpenAIProvider(api_key=key or None, model=connection.model,
                                       base_url=connection.base_url or info.default_url)
    # Someone is waiting at a chart: one attempt, and give up quickly when the provider can't be reached.
    provider.timeout = REQUEST_TIMEOUT_SECONDS
    provider.max_retries = 0
    return provider


def readable_error(error: Exception, connection: ModelConnection) -> str:
    """A provider's failure in words for the person, without the key."""
    text = str(error) or error.__class__.__name__
    try:
        key = decrypt_key(connection.api_key_encrypted)
    except ModelConnectionError:
        key = ''
    if key:
        text = text.replace(key, '***')
    lowered = text.lower()
    name = PROVIDERS[connection.provider].name if connection.provider in PROVIDERS else 'The provider'
    if any(sign in lowered for sign in ('401', 'unauthorized', 'invalid api key', 'invalid x-api-key',
                                        'authentication', 'incorrect api key')):
        return f'{name} did not accept the API key. Check it under Account, AI model.'
    if any(sign in lowered for sign in ('404', 'not found', 'does not exist', 'no such model')):
        return f'{name} does not know the model "{connection.model}". Check the model name.'
    if any(sign in lowered for sign in ('429', 'rate limit', 'quota', 'insufficient', 'credit')):
        return f'{name} refused the request: the rate limit or the account balance was reached.'
    if any(sign in lowered for sign in ('timed out', 'timeout', 'connection', 'refused', 'unreachable')):
        where = connection.base_url or name
        return f'Could not reach {where}. Check that it is running and the address is right.'
    return f'{name} returned an error: {text[:200]}'
