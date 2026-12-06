"""PaperTradeClient against a mocked backend: the paths, methods and body shapes it relies on."""
import json

import httpx
import pytest

from papertrade_mcp import client as client_module
from papertrade_mcp.client import PaperTradeClient, PaperTradeError
from papertrade_mcp.config import get_settings


@pytest.fixture
def backend(monkeypatch):
    """A PaperTradeClient whose requests go to `routes` instead of the network."""
    monkeypatch.setenv('PAPERTRADE_API_BASE', 'http://backend.test/api')
    monkeypatch.setenv('PAPERTRADE_API_KEY', 'opt_' + 'f' * 40)
    get_settings.cache_clear()
    routes, seen = {}, []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        status, body = routes[(request.method, request.url.path)]
        if isinstance(body, str):
            return httpx.Response(status, text=body)
        return httpx.Response(status, json=body)

    pt = PaperTradeClient()
    pt._client = httpx.Client(base_url='http://backend.test/api', transport=httpx.MockTransport(handler),
                              headers=dict(pt._client.headers))
    yield pt, routes, seen
    get_settings.cache_clear()


def test_requests_carry_the_key(backend):
    pt, routes, seen = backend
    routes[('GET', '/api/users/agents/me/')] = (200, {'agent': {}})
    pt.me()
    assert seen[0].headers['Authorization'] == 'Bearer opt_' + 'f' * 40
    assert seen[0].headers['User-Agent'] == f'papertrade-mcp/{client_module.__version__}'


def test_get_quote_unwraps_the_quote(backend):
    pt, routes, _ = backend
    routes[('GET', '/api/stocks/quote/AAPL/')] = (200, {'data': {'symbol': 'AAPL', 'price': 150.0}, 'success': True})
    assert pt.get_quote('AAPL') == {'symbol': 'AAPL', 'price': 150.0}
    routes[('GET', '/api/stocks/quote/NOPE/')] = (404, {'data': None, 'success': False, 'errors': []})
    with pytest.raises(PaperTradeError) as error:
        pt.get_quote('NOPE')
    assert (error.value.code, error.value.status) == ('no_quote', 404)


def test_get_quotes_posts_the_symbols(backend):
    pt, routes, seen = backend
    routes[('POST', '/api/stocks/quotes/')] = (200, {'quotes': {
        'AAPL': {'data': {'price': 150.0}, 'success': True},
        'NOPE': {'data': None, 'success': False},
    }})
    assert pt.get_quotes(['AAPL', 'NOPE']) == {'quotes': {'AAPL': {'price': 150.0}}, 'missing': ['NOPE']}
    assert json.loads(seen[0].content) == {'symbols': ['AAPL', 'NOPE']}


def test_trading_uses_the_agent_endpoints(backend):
    pt, routes, seen = backend
    routes[('POST', '/api/users/agents/me/trades/')] = (201, {'trade': {}})
    routes[('GET', '/api/users/agents/me/trades/')] = (200, {'trades': []})
    routes[('GET', '/api/users/agents/me/portfolio/')] = (200, {'holdings': []})
    pt.execute_trade('aapl', 'buy', 1.5)
    pt.get_trades(limit=10, run_id='r1')
    pt.get_portfolio()
    assert json.loads(seen[0].content) == {'symbol': 'AAPL', 'side': 'BUY', 'quantity': 1.5, 'order_type': 'MARKET'}
    assert dict(seen[1].url.params) == {'limit': '10', 'run_id': 'r1'}


def test_error_envelopes(backend):
    pt, routes, _ = backend
    routes[('GET', '/api/users/agents/me/')] = (403, {'error_code': 'not_an_agent', 'message': 'Use an agent key.'})
    with pytest.raises(PaperTradeError) as error:
        pt.me()
    assert error.value.to_dict() == {'error': True, 'error_code': 'not_an_agent', 'message': 'Use an agent key.', 'http_status': 403}

    routes[('POST', '/api/users/agents/me/trades/')] = (409, {'error_code': 'run_ended', 'message': 'Ended.', 'run': {'id': 'r1'}})
    with pytest.raises(PaperTradeError) as error:
        pt.execute_trade('AAPL', 'BUY', 1)
    assert error.value.extra == {'run': {'id': 'r1'}}

    routes[('GET', '/api/stocks/search/')] = (400, {'error': "Query parameter 'q' is required"})
    with pytest.raises(PaperTradeError) as error:
        pt.search_symbols('')
    assert (error.value.code, error.value.message) == ('http_400', "Query parameter 'q' is required")

    routes[('GET', '/api/users/benchmarks/')] = (500, '<html>Server Error</html>')
    with pytest.raises(PaperTradeError) as error:
        pt.list_benchmarks()
    assert error.value.code == 'http_500' and 'HTML' in error.value.message


def test_network_errors(backend):
    pt, _, _ = backend

    def refuse(request):
        raise httpx.ConnectError('connection refused')

    pt._client = httpx.Client(base_url='http://backend.test/api', transport=httpx.MockTransport(refuse))
    with pytest.raises(PaperTradeError) as error:
        pt.me()
    assert (error.value.code, error.value.status) == ('network_error', 0)
