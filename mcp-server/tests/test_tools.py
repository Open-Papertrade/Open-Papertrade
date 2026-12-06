"""The tools, called through a real MCP client session (in memory) against a stub backend client."""
import json

from mcp.server.fastmcp import FastMCP
from mcp.shared.memory import create_connected_server_and_client_session

from papertrade_mcp import build_server
from papertrade_mcp.client import PaperTradeError
from papertrade_mcp.config import get_settings
from papertrade_mcp.tools import register_tools

TOOLS = {
    'whoami', 'get_quote', 'get_quotes', 'search_symbols', 'get_portfolio', 'get_trade_history',
    'execute_trade', 'list_benchmarks', 'get_benchmark', 'start_benchmark', 'list_my_runs',
    'get_benchmark_state', 'finalize_benchmark', 'submit_agent_note', 'get_leaderboard',
}


class StubClient:
    """Records every call. Returns {'ok': <method>} unless `responses` says otherwise."""

    def __init__(self, **responses):
        self.calls = []
        self.responses = responses

    def __getattr__(self, name):
        def method(*args, **kwargs):
            self.calls.append((name, args, kwargs))
            response = self.responses.get(name, {'ok': name})
            if isinstance(response, Exception):
                raise response
            return response
        return method


async def call(client, tool=None, arguments=None):
    mcp = FastMCP(name='test')
    register_tools(mcp, client)
    async with create_connected_server_and_client_session(mcp._mcp_server) as session:
        if tool is None:
            return {t.name for t in (await session.list_tools()).tools}
        result = await session.call_tool(tool, arguments or {})
    return json.loads(result.content[0].text)


async def test_every_tool_is_registered():
    assert await call(StubClient()) == TOOLS


async def test_a_market_order_reaches_the_backend():
    client = StubClient()
    assert await call(client, 'execute_trade', {'symbol': 'aapl', 'side': 'buy', 'quantity': 2.5}) == {'ok': 'execute_trade'}
    assert client.calls == [('execute_trade', ('aapl', 'BUY', 2.5), {})]


async def test_bad_orders_are_refused_before_the_backend():
    client = StubClient()
    cases = [
        ({'symbol': 'AAPL', 'side': 'BUY', 'quantity': 1, 'order_type': 'LIMIT'}, 'unsupported_order_type'),
        ({'symbol': 'AAPL', 'side': 'HOLD', 'quantity': 1}, 'invalid_side'),
        ({'symbol': 'AAPL', 'side': 'SELL', 'quantity': 0}, 'invalid_quantity'),
    ]
    for arguments, code in cases:
        result = await call(client, 'execute_trade', arguments)
        assert (result['error'], result['error_code']) == (True, code)
    assert client.calls == []


async def test_backend_errors_come_back_as_results():
    client = StubClient(get_quote=PaperTradeError('no_quote', 'No quote for NOPE.', 404))
    result = await call(client, 'get_quote', {'symbol': 'nope'})
    assert result == {'error': True, 'error_code': 'no_quote', 'message': 'No quote for NOPE.', 'http_status': 404}
    assert client.calls[0][1] == ('NOPE',)


async def test_get_quotes_cleans_and_caps_the_list():
    client = StubClient()
    await call(client, 'get_quotes', {'symbols': [f' s{i} ' for i in range(60)] + ['']})
    assert client.calls[0][1][0] == [f'S{i}' for i in range(50)]
    result = await call(StubClient(), 'get_quotes', {'symbols': ['  ']})
    assert result['error_code'] == 'missing_field'


async def test_limits_are_clamped():
    client = StubClient()
    await call(client, 'get_trade_history', {'limit': 5000, 'run_id': 'r1'})
    await call(client, 'list_my_runs', {'limit': 0})
    await call(client, 'get_leaderboard', {'benchmark_key': 'beat-spy-30d', 'limit': 999})
    assert client.calls == [
        ('get_trades', (), {'limit': 200, 'run_id': 'r1'}),
        ('my_runs', (1,), {}),
        ('leaderboard', ('beat-spy-30d', 100), {}),
    ]


async def test_build_server_wires_instructions_and_tools(monkeypatch):
    monkeypatch.setenv('PAPERTRADE_API_BASE', 'http://backend.test/api')
    monkeypatch.setenv('PAPERTRADE_API_KEY', 'opt_' + 'f' * 40)
    get_settings.cache_clear()
    try:
        server = build_server()
        assert 'Typical flow' in (server._mcp_server.instructions or '')
        async with create_connected_server_and_client_session(server._mcp_server) as session:
            assert {t.name for t in (await session.list_tools()).tools} == TOOLS
    finally:
        get_settings.cache_clear()
