"""
HTTP client for the Open Papertrade Django backend.

Everything the MCP server does is a thin wrapper around this. Keeping
the HTTP layer isolated has two benefits:

    1. Tools stay easy to read — they call `client.get_portfolio()`, not
       `httpx.get(...)` with headers and error handling inline.
    2. Every backend call runs through one place where we log, retry
       (currently no retries — added if needed), and translate the
       backend's error envelope into a normal Python exception.

Error handling model
--------------------
The agent endpoints return `{"error_code": "...", "message": "..."}` on
error; other endpoints use `{"error": "..."}` or DRF's `{"detail": "..."}`.
`PaperTradeError` turns any of these into one shape, so tools can catch it
and return the model-friendly `{"error": true, "error_code", "message"}`.

Every method logs (at DEBUG for happy paths, INFO for state changes,
WARNING for backend errors, EXCEPTION for network failures).
"""
from __future__ import annotations

import logging
from typing import Any
from urllib.parse import quote

import httpx

from ._version import __version__
from .config import get_settings

logger = logging.getLogger(__name__)


class PaperTradeError(Exception):
    """Backend returned an error. Fields mirror the JSON envelope."""

    def __init__(self, code: str, message: str, status: int, extra: dict | None = None):
        super().__init__(f'{code}: {message}')
        self.code = code
        self.message = message
        self.status = status
        self.extra = extra or {}

    def to_dict(self) -> dict:
        return {
            'error': True,
            'error_code': self.code,
            'message': self.message,
            'http_status': self.status,
            **self.extra,
        }


def _error_from_response(resp: httpx.Response, body: Any) -> PaperTradeError:
    """Build a PaperTradeError from whichever error shape the backend sent."""
    status = resp.status_code
    if not isinstance(body, dict):
        text = resp.text.strip()
        if text.startswith('<'):
            message = f'The backend returned HTTP {status} with an HTML page; check its logs.'
        else:
            message = text[:400] or f'The backend returned HTTP {status}.'
        return PaperTradeError(f'http_{status}', message, status)

    message = body.get('message') or body.get('detail')
    if not message and isinstance(body.get('error'), str):
        message = body['error']
    if not message and isinstance(body.get('errors'), list) and body['errors']:
        first = body['errors'][0]
        message = first.get('message') if isinstance(first, dict) else str(first)
    # Only the agent API's envelope carries useful extra fields (run_id, cost, held...).
    extra = (
        {k: v for k, v in body.items() if k not in ('error_code', 'message')}
        if 'error_code' in body else {}
    )
    return PaperTradeError(
        code=body.get('error_code') or f'http_{status}',
        message=str(message or f'The backend returned HTTP {status}.'),
        status=status,
        extra=extra,
    )


class PaperTradeClient:
    """Synchronous HTTP client.

    We use sync httpx because MCP tools are declared synchronously in the
    FastMCP decorator style. Under the hood FastMCP will spin them into
    threads — sync-in-sync is the least surprising code.
    """

    def __init__(self) -> None:
        s = get_settings()
        self.base = s.api_base
        self._client = httpx.Client(
            base_url=s.api_base,
            timeout=s.http_timeout,
            headers={
                'Authorization': f'Bearer {s.api_key}',
                'User-Agent': f'papertrade-mcp/{__version__}',
                'Accept': 'application/json',
            },
        )
        logger.info('client: initialised base=%s timeout=%.1fs', s.api_base, s.http_timeout)

    # ────────────────────────────────────────────────────────────
    # Internal request helper
    # ────────────────────────────────────────────────────────────

    def _request(self, method: str, path: str, **kw) -> Any:
        logger.debug('http: %s %s', method, path)
        try:
            resp = self._client.request(method, path, **kw)
        except httpx.HTTPError as e:
            logger.exception('http: transport error on %s %s', method, path)
            raise PaperTradeError(
                'network_error',
                f'Could not reach the backend at {self.base}: {e}',
                status=0,
            ) from e

        # 204 No Content — some DELETEs return empty bodies.
        if resp.status_code == 204:
            return None

        try:
            body = resp.json()
        except ValueError:
            body = None

        if resp.is_error:
            error = _error_from_response(resp, body)
            logger.warning('http: %s %s → %d %s', method, path, resp.status_code, error.message[:200])
            raise error
        if body is None:
            raise PaperTradeError(
                'bad_response',
                f'The backend answered {method} {path} with something other than JSON.',
                status=resp.status_code,
            )

        logger.debug('http: %s %s → %d ok', method, path, resp.status_code)
        return body

    def _get(self, path: str, **kw) -> Any:
        return self._request('GET', path, **kw)

    def _post(self, path: str, json: dict | None = None) -> Any:
        return self._request('POST', path, json=json or {})

    # ────────────────────────────────────────────────────────────
    # Agent identity + benchmark lifecycle
    # ────────────────────────────────────────────────────────────

    def me(self) -> dict:
        return self._get('/users/agents/me/')

    def my_runs(self, limit: int = 20) -> dict:
        return self._get('/users/agents/me/runs/', params={'limit': limit})

    def list_benchmarks(self) -> dict:
        return self._get('/users/benchmarks/')

    def get_benchmark(self, key: str) -> dict:
        return self._get(f'/users/benchmarks/{quote(key, safe="")}/')

    def start_benchmark(self, key: str) -> dict:
        return self._post(f'/users/benchmarks/{quote(key, safe="")}/runs/')

    def get_run(self, run_id: str) -> dict:
        return self._get(f'/users/benchmark-runs/{quote(run_id, safe="")}/')

    def finalize_run(self, run_id: str) -> dict:
        return self._post(f'/users/benchmark-runs/{quote(run_id, safe="")}/finalize/')

    def append_note(self, run_id: str, kind: str, content: str) -> dict:
        return self._post(
            f'/users/benchmark-runs/{quote(run_id, safe="")}/notes/',
            json={'kind': kind, 'content': content},
        )

    def leaderboard(self, key: str, limit: int = 25) -> dict:
        return self._get(f'/users/benchmarks/{quote(key, safe="")}/leaderboard/', params={'limit': limit})

    # ────────────────────────────────────────────────────────────
    # Market data
    # ────────────────────────────────────────────────────────────

    def get_quote(self, symbol: str) -> dict:
        """The quote itself: {symbol, price, change, changePercent, ...}."""
        try:
            body = self._get(f'/stocks/quote/{quote(symbol, safe="")}/')
        except PaperTradeError as e:
            if e.status == 404:
                raise PaperTradeError(
                    'no_quote',
                    f'No quote for {symbol}. Check the ticker with search_symbols.',
                    status=404,
                ) from e
            raise
        return body.get('data') or {}

    def get_quotes(self, symbols: list[str]) -> dict:
        """{quotes: {SYMBOL: quote}, missing: [SYMBOL, ...]}."""
        body = self._post('/stocks/quotes/', json={'symbols': symbols})
        quotes, missing = {}, []
        for symbol, result in (body.get('quotes') or {}).items():
            if isinstance(result, dict) and result.get('success') and result.get('data'):
                quotes[symbol] = result['data']
            else:
                missing.append(symbol)
        return {'quotes': quotes, 'missing': missing}

    def search_symbols(self, query: str) -> dict:
        return self._get('/stocks/search/', params={'q': query})

    # ────────────────────────────────────────────────────────────
    # Portfolio and trading
    # ────────────────────────────────────────────────────────────

    def get_portfolio(self) -> dict:
        return self._get('/users/agents/me/portfolio/')

    def get_trades(self, limit: int = 50, run_id: str | None = None) -> dict:
        params: dict[str, Any] = {'limit': limit}
        if run_id:
            params['run_id'] = run_id
        return self._get('/users/agents/me/trades/', params=params)

    def execute_trade(self, symbol: str, side: str, quantity: float) -> dict:
        """Place a market order. The backend prices it at a fresh live quote."""
        return self._post('/users/agents/me/trades/', json={
            'symbol': symbol.upper(),
            'side': side.upper(),
            'quantity': quantity,
            'order_type': 'MARKET',
        })
