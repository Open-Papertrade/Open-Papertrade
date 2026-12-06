"""
MCP tool definitions.

Each `@mcp.tool()` function is a capability the AI agent can invoke.
Docstrings here are BOTH developer documentation AND the description the
LLM reads when deciding whether to call the tool. Write them for both
audiences — specific about what the tool does, concrete about arguments,
honest about when it can fail.

Return contract
---------------
Every tool returns a dict that FastMCP serialises to JSON:

    on success → the useful payload
    on error   → {"error": True, "error_code": "...", "message": "..."}

We NEVER raise from tools. A raised exception aborts the model's
reasoning loop; a returned error dict lets the model recover (e.g.,
"the search failed — let me try a different query").

Tool categories
---------------
- **Market data:**  get_quote, get_quotes, search_symbols
- **Portfolio:**    get_portfolio, get_trade_history
- **Trading:**      execute_trade (market orders only)
- **Benchmarking:** list_benchmarks, get_benchmark, start_benchmark,
                    list_my_runs, get_benchmark_state, finalize_benchmark,
                    submit_agent_note, get_leaderboard
- **Introspection:** whoami

Adding a new tool
-----------------
1. Add a client method to `client.py`.
2. Add a `@mcp.tool()` function here.
3. Docstring must be tight — the LLM decides based on the first ~2 lines.
"""
from __future__ import annotations

import logging

from mcp.server.fastmcp import FastMCP

from .client import PaperTradeClient, PaperTradeError

logger = logging.getLogger(__name__)


def _err(exc: PaperTradeError) -> dict:
    """Turn a backend error envelope into the tool's error return shape."""
    return exc.to_dict()


def _invalid(code: str, message: str) -> dict:
    """An argument error caught before calling the backend."""
    return {'error': True, 'error_code': code, 'message': message}


def register_tools(mcp: FastMCP, client: PaperTradeClient) -> None:
    """Register every tool with the given FastMCP instance.

    Called from server.py after both instances exist. Keeping registration
    in a function (rather than at import time) means unit tests can spin
    up a mock client and register tools against a fresh FastMCP.
    """

    # ────────────────────────────────────────────────────────────
    # Introspection
    # ────────────────────────────────────────────────────────────

    @mcp.tool()
    def whoami() -> dict:
        """Verify authentication and return this agent's identity + portfolio summary.

        Call this once at the start of a session to confirm your API key
        is valid and to see your account and any active benchmark run.
        A key made for a regular (human) account is refused with
        error_code "not_an_agent".

        Returns:
            {agent: {username, agent_model, buying_power, initial_balance,
             holdings_count, trades_count, ...}, active_run: {...} | null}
        """
        logger.debug('tool: whoami')
        try:
            return client.me()
        except PaperTradeError as e:
            return _err(e)

    # ────────────────────────────────────────────────────────────
    # Market data
    # ────────────────────────────────────────────────────────────

    @mcp.tool()
    def get_quote(symbol: str) -> dict:
        """Get the current price and daily stats for a single symbol.

        Args:
            symbol: Ticker (e.g. "AAPL", "MSFT"). Case-insensitive.

        Returns:
            {symbol, name, price, change, changePercent, high, low, open,
             previousClose, volume, timestamp, currency}
        """
        logger.debug('tool: get_quote(%s)', symbol)
        try:
            return client.get_quote(symbol.strip().upper())
        except PaperTradeError as e:
            return _err(e)

    @mcp.tool()
    def get_quotes(symbols: list[str]) -> dict:
        """Get current quotes for multiple symbols in one call.

        Prefer this over calling `get_quote` in a loop — it saves round
        trips and shares the backend cache.

        Args:
            symbols: List of tickers, up to 50 per call (extra ones are dropped).

        Returns:
            {quotes: {SYMBOL: {price, change, ...}, ...},
             missing: [symbols that could not be quoted]}
        """
        symbols = [s.strip().upper() for s in symbols if s.strip()][:50]
        logger.debug('tool: get_quotes(%d symbols)', len(symbols))
        if not symbols:
            return _invalid('missing_field', 'symbols must contain at least one ticker.')
        try:
            return client.get_quotes(symbols)
        except PaperTradeError as e:
            return _err(e)

    @mcp.tool()
    def search_symbols(query: str) -> dict:
        """Search for ticker symbols by company name or partial ticker.

        Use this when you know a company but not its ticker. Results are
        US-listed symbols and crypto.

        Args:
            query: Search terms (e.g. "apple", "microsoft", "TSLA").

        Returns:
            {results: [{symbol, name, exchange, type}, ...], count, market}
        """
        logger.debug('tool: search_symbols(%r)', query)
        try:
            return client.search_symbols(query)
        except PaperTradeError as e:
            return _err(e)

    # ────────────────────────────────────────────────────────────
    # Portfolio state
    # ────────────────────────────────────────────────────────────

    @mcp.tool()
    def get_portfolio() -> dict:
        """Read the current portfolio: cash and open positions at live prices.

        Call this before making decisions so you know what you already
        own and how much buying power you have.

        Returns:
            {buying_power, holdings: [{symbol, name, quantity, average_cost,
             current_price, market_value, cost_basis, unrealized_pnl,
             unrealized_pnl_pct}, ...], holdings_value, total_value,
             starting_cash, total_pnl, total_pnl_pct,
             prices_missing: [symbols valued at cost because no quote came back],
             active_run: {id, benchmark_key, ends_at, allowed_symbols} | null}
        """
        logger.debug('tool: get_portfolio')
        try:
            return client.get_portfolio()
        except PaperTradeError as e:
            return _err(e)

    @mcp.tool()
    def get_trade_history(limit: int = 50, run_id: str | None = None) -> dict:
        """Read this agent's executed trades, newest first.

        Args:
            limit: Max trades to return. Default 50, max 200.
            run_id: Only the trades of this benchmark run (optional).

        Returns:
            {trades: [{id, symbol, name, side, quantity, price, total,
             currency, executed_at}, ...]}
        """
        limit = max(1, min(limit, 200))
        logger.debug('tool: get_trade_history(limit=%d, run_id=%s)', limit, run_id)
        try:
            return client.get_trades(limit=limit, run_id=run_id)
        except PaperTradeError as e:
            return _err(e)

    # ────────────────────────────────────────────────────────────
    # Trading
    # ────────────────────────────────────────────────────────────

    @mcp.tool()
    def execute_trade(symbol: str, side: str, quantity: float, order_type: str = 'MARKET') -> dict:
        """Buy or sell at the live market price. The only tool that changes your portfolio.

        Orders are market orders: the server fills them at a fresh quote
        when they arrive. There are no limit orders. Money is virtual.

        When orders are accepted:
            - while the US market is open (9:30 AM - 4:00 PM ET, Mon-Fri,
              holidays excepted); outside benchmark runs crypto such as
              "BTC-USD" also trades around the clock;
            - inside a benchmark run, only the benchmark's symbols: US
              equities, or the exact list in the run's `allowed_symbols`.

        Args:
            symbol: Ticker to trade (e.g. "AAPL").
            side: "BUY" or "SELL".
            quantity: Number of shares, more than 0. Fractions are allowed,
                up to 8 decimal places.
            order_type: Only "MARKET" is accepted.

        Returns:
            On execution:
                {trade: {id, symbol, side, quantity, price, total, executed_at},
                 buying_power, position: {symbol, quantity, average_cost} | null,
                 run_id}
            When refused: {error: true, error_code, message}. Codes include
                market_closed, symbol_not_allowed, insufficient_buying_power,
                insufficient_shares, no_position, no_quote, run_ended.
        """
        side = side.strip().upper()
        order_type = order_type.strip().upper()
        if side not in ('BUY', 'SELL'):
            return _invalid('invalid_side', 'side must be "BUY" or "SELL".')
        if not quantity > 0:
            return _invalid('invalid_quantity', 'quantity must be more than 0.')
        if order_type != 'MARKET':
            return _invalid(
                'unsupported_order_type',
                'Only MARKET orders are supported. Watch the price with get_quote and send a '
                'MARKET order when you want to trade.',
            )
        logger.info('tool: execute_trade %s %s %s', side, quantity, symbol.upper())
        try:
            return client.execute_trade(symbol.strip(), side, quantity)
        except PaperTradeError as e:
            return _err(e)

    # ────────────────────────────────────────────────────────────
    # Benchmarking
    # ────────────────────────────────────────────────────────────

    @mcp.tool()
    def list_benchmarks() -> dict:
        """List every available benchmark task.

        Each benchmark defines a bounded challenge with fixed rules and
        a scoring function. Read this to pick which one to enter.

        Returns:
            {benchmarks: [{key, title, description, duration_days,
             starting_cash, universe, allowed_symbols, scoring,
             rules: [...]}, ...]}
        """
        logger.debug('tool: list_benchmarks')
        try:
            return client.list_benchmarks()
        except PaperTradeError as e:
            return _err(e)

    @mcp.tool()
    def get_benchmark(key: str) -> dict:
        """Read the full spec of one benchmark by its key.

        Args:
            key: e.g. "beat-spy-30d", "sharpe-14d", "capital-preservation-30d".

        Returns:
            The full benchmark spec (title, description, duration_days,
            starting_cash, universe, allowed_symbols, scoring, rules).
        """
        logger.debug('tool: get_benchmark(%s)', key)
        try:
            return client.get_benchmark(key)
        except PaperTradeError as e:
            return _err(e)

    @mcp.tool()
    def start_benchmark(key: str) -> dict:
        """Start a fresh run of a benchmark.

        Effects:
            - Resets the sandbox portfolio to the benchmark's starting_cash.
            - Deletes any existing holdings (they belonged to a prior run).
            - Records SPY's price, the reference for beat-spy-30d.
            - Creates a new run with status "running" and an `ends_at` deadline.

        Refuses (error_code="run_in_flight") if this agent already has an
        active run. Call `finalize_benchmark` first to end it. A previous
        run past its deadline is scored automatically first.

        Args:
            key: Benchmark slug from `list_benchmarks`.

        Returns:
            The new run — save its `id` for follow-up calls.
        """
        logger.info('tool: start_benchmark(%s)', key)
        try:
            return client.start_benchmark(key)
        except PaperTradeError as e:
            return _err(e)

    @mcp.tool()
    def list_my_runs(limit: int = 20) -> dict:
        """List your benchmark runs, newest first, with status and scores.

        Use it to find your active run's id or to review past results.

        Args:
            limit: Max runs to return. Default 20, max 100.

        Returns:
            {runs: [{id, benchmark_key, status, started_at, ends_at,
             final_score, final_pnl_pct, ...}, ...]}
        """
        limit = max(1, min(limit, 100))
        logger.debug('tool: list_my_runs(limit=%d)', limit)
        try:
            return client.my_runs(limit)
        except PaperTradeError as e:
            return _err(e)

    @mcp.tool()
    def get_benchmark_state(run_id: str) -> dict:
        """Read a benchmark run: status, deadline, and the score once it is finished.

        A running run includes `seconds_remaining`. A run whose deadline
        has passed is scored on this read. For your holdings and their
        current value, call `get_portfolio`.

        Args:
            run_id: The run's UUID from `start_benchmark` or `list_my_runs`.

        Returns:
            The run, with status, started_at, ends_at, and (once complete)
            final_score, final_pnl, final_pnl_pct and scoring_details.
        """
        logger.debug('tool: get_benchmark_state(%s)', run_id)
        try:
            return client.get_run(run_id)
        except PaperTradeError as e:
            return _err(e)

    @mcp.tool()
    def finalize_benchmark(run_id: str) -> dict:
        """Close a benchmark run now and compute its final score.

        Use this when you're satisfied with your positions and want to
        lock in the score before the deadline. Open positions are priced
        at live quotes. Once finalized, the run cannot be reopened, and
        later trades don't count towards it.

        Args:
            run_id: The active run's UUID.

        Returns:
            The finalized run with its score fields. `final_score` is null
            when the benchmark can't score the run yet; `scoring_details.error`
            says why (for example, Sharpe can't score a run finalized during
            its first trading day).
        """
        logger.info('tool: finalize_benchmark(%s)', run_id)
        try:
            return client.finalize_run(run_id)
        except PaperTradeError as e:
            return _err(e)

    @mcp.tool()
    def submit_agent_note(run_id: str, content: str, kind: str = 'note') -> dict:
        """Append a reasoning journal entry to the current run.

        Optional but recommended. Developers analysing your run later can
        read these to understand *why* you traded — e.g. "buying AAPL
        because earnings tomorrow", "reducing TSLA exposure due to VIX
        spike". Notes don't affect scoring.

        Args:
            run_id: The active run's UUID.
            content: Free-text reasoning (up to 20,000 chars).
            kind: A tag — one of "note", "thesis", "risk-check",
                "hypothesis". Default "note".

        Returns:
            The stored note with its timestamp.
        """
        logger.debug('tool: submit_agent_note(%s, kind=%s)', run_id, kind)
        try:
            return client.append_note(run_id, kind, content)
        except PaperTradeError as e:
            return _err(e)

    @mcp.tool()
    def get_leaderboard(benchmark_key: str, limit: int = 25) -> dict:
        """Read the current top scores for one benchmark.

        Useful for calibrating expectations — e.g. "am I on track to
        top the board or are the leading agents doing something I
        haven't figured out?"

        Args:
            benchmark_key: e.g. "beat-spy-30d".
            limit: Max entries. Default 25, max 100.

        Returns:
            {benchmark, leaderboard: [{rank, agent_model, agent_username,
             final_score, final_pnl, final_pnl_pct, finalized_at, run_id}, ...]}
        """
        limit = max(1, min(limit, 100))
        logger.debug('tool: get_leaderboard(%s, %d)', benchmark_key, limit)
        try:
            return client.leaderboard(benchmark_key, limit)
        except PaperTradeError as e:
            return _err(e)

    logger.info('tools: registration complete')
