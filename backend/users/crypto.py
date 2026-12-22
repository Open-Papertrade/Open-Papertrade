"""
Encryption for secrets the server has to read back later (a connected model's
API key, a 2FA secret), and hashing for one-time tokens it only has to compare
(email verification and password reset links).

The encryption key is derived from SECRET_KEY. Keys listed in
SECRET_KEY_FALLBACKS are still accepted for reading, so SECRET_KEY can be
changed without losing what was stored with the old one.
"""
from __future__ import annotations

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from django.conf import settings


class SecretUnreadable(Exception):
    """A stored secret can't be decrypted with SECRET_KEY or any of its fallbacks."""


def _fernet(secret_key: str, purpose: str) -> Fernet:
    digest = hashlib.sha256(f'open-papertrade:{purpose}:'.encode() + secret_key.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def _keyring(purpose: str) -> MultiFernet:
    keys = [settings.SECRET_KEY, *getattr(settings, 'SECRET_KEY_FALLBACKS', [])]
    return MultiFernet([_fernet(key, purpose) for key in keys])


def encrypt(value: str, purpose: str) -> str:
    """`value` encrypted for storage. `purpose` keeps secrets of different kinds apart."""
    return _keyring(purpose).encrypt(value.encode()).decode()


def decrypt(stored: str, purpose: str) -> str:
    """The value stored by `encrypt`. Empty stays empty; raises SecretUnreadable when no key fits."""
    if not stored:
        return ''
    try:
        return _keyring(purpose).decrypt(stored.encode()).decode()
    except (InvalidToken, ValueError, TypeError):
        raise SecretUnreadable(purpose) from None


def is_encrypted(stored: str) -> bool:
    """Whether `stored` looks like a value from `encrypt` (Fernet tokens start with gAAAAA)."""
    return bool(stored) and stored.startswith('gAAAAA')


def hash_token(token: str) -> str:
    """What is stored for a one-time link token: its SHA-256, so the database never holds a usable link."""
    return hashlib.sha256(token.encode()).hexdigest() if token else ''
