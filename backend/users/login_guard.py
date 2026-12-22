"""
Limits on guessing passwords and codes.

Each wrong password or 2FA code counts against the account (by email or user)
and against the address it came from. Once either reaches its limit within
LOGIN_LOCKOUT_SECONDS, further attempts are refused, right or wrong, until the
window has passed. A successful sign-in clears the account's count.

Counts live in the shared cache (see CACHES in settings), so every server
process sees the same numbers.
"""
from __future__ import annotations

import hashlib
import math
import time

from django.conf import settings
from django.core.cache import cache
from rest_framework import status
from rest_framework.response import Response


def client_ip(request) -> str:
    # Behind a proxy the address is the proxy's; REMOTE_ADDR is used on purpose, because
    # X-Forwarded-For is set by the client and would let anyone pick a fresh "address" per try.
    return request.META.get('REMOTE_ADDR', '') or 'unknown'


def _key(kind: str, value: str) -> str:
    return f'login-guard:{kind}:' + hashlib.sha256(value.lower().encode()).hexdigest()[:32]


def _limits(kind: str) -> int:
    return settings.LOGIN_MAX_FAILURES_PER_IP if kind == 'ip' else settings.LOGIN_MAX_FAILURES


def _state(kind: str, value: str) -> dict:
    return cache.get(_key(kind, value)) or {'count': 0, 'since': time.time()}


def seconds_locked(request, account: str, scope: str = 'password') -> int:
    """Seconds until attempts are allowed again for this account or address; 0 when they are allowed now."""
    window = settings.LOGIN_LOCKOUT_SECONDS
    now = time.time()
    longest = 0
    for kind, value in ((f'{scope}-account', account), ('ip', client_ip(request))):
        if not value:
            continue
        state = _state(kind, value)
        if state['count'] >= _limits(kind):
            longest = max(longest, math.ceil(state['since'] + window - now))
    return max(0, longest)


def record_failure(request, account: str, scope: str = 'password') -> None:
    window = settings.LOGIN_LOCKOUT_SECONDS
    now = time.time()
    for kind, value in ((f'{scope}-account', account), ('ip', client_ip(request))):
        if not value:
            continue
        state = _state(kind, value)
        if now - state['since'] > window:
            state = {'count': 0, 'since': now}
        state['count'] += 1
        cache.set(_key(kind, value), state, window)


def clear(account: str, scope: str = 'password') -> None:
    cache.delete(_key(f'{scope}-account', account))


def locked_response(seconds: int) -> Response:
    minutes = max(1, math.ceil(seconds / 60))
    response = Response(
        {'error': f'Too many failed attempts. Try again in {minutes} minute{"s" if minutes != 1 else ""}.',
         'code': 'locked', 'retryAfter': seconds},
        status=status.HTTP_429_TOO_MANY_REQUESTS,
    )
    response['Retry-After'] = str(seconds)
    return response
