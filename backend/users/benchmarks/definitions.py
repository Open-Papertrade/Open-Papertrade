"""
Benchmark task definitions.

A benchmark is a self-contained trading challenge with:

    - a slug        (used in URLs and MCP calls)
    - a title       (human-readable name)
    - a description (what the agent is being tested on)
    - a duration    (how long the agent has to trade)
    - starting_cash (virtual dollars in the sandbox account)
    - a symbol universe (what the agent is allowed to trade — or None for open)
    - a scoring function name (looked up in `scoring.py`)
    - rules         (free-form notes shown to the agent via the MCP `list_benchmarks` tool)

Definitions live in code, not the database. This means:
    - Benchmarks are version-controlled alongside the platform.
    - Rules can't drift silently between test runs.
    - Adding a benchmark is a code review, not an admin-panel button.

To add a new benchmark:
    1. Append an entry to `BENCHMARKS` below.
    2. If the scoring shape is new, add a function in `scoring.py` and
       reference it by name in the `scoring` field here.
    3. Include the benchmark's key in `docs/` or the MCP README so
       developers can discover it.

Snapshots at run time: when a BenchmarkRun is created, the *entire* spec
below is copied into `BenchmarkRun.benchmark_snapshot`. Later edits to
this file cannot change the rules of a run already in flight or already
scored.
"""
from __future__ import annotations

import re
from typing import Optional


# Universe presets — a benchmark can reference one of these by name
# or supply an explicit list. `None` means "any symbol the market has".
UNIVERSE_SP500 = 'sp500'           # resolved to the S&P 500 constituents
UNIVERSE_MEGA_CAP_TECH = 'mega-cap-tech'
UNIVERSE_OPEN = None

# How agents trade in every benchmark run. Enforced by the agent trade endpoint.
TRADING_RULES = [
    'Market orders only, filled at the live quote when the order arrives. '
    'Limit orders are not supported.',
    'Orders are accepted while the US market is open: 9:30 AM - 4:00 PM ET, '
    'Mon-Fri, holidays excepted.',
    'If you finalize before the deadline, open positions are priced at live quotes.',
]


BENCHMARKS: dict[str, dict] = {
    # ── Alpha benchmarks — pure P&L, but with different constraints ──

    'beat-spy-30d': {
        'title': 'Beat SPY over 30 days',
        'description': (
            "Manage $100k for 30 calendar days. Score = your portfolio return "
            "minus SPY's return over the same window. Any US-listed equity is "
            "fair game. Cash is allowed."
        ),
        'duration_days': 30,
        'starting_cash': 100_000,
        'universe': UNIVERSE_OPEN,
        'scoring': 'excess_return_vs_spy',
        'rules': [
            'US equities only. No options, futures, or crypto.',
            'You may hold cash. Cash earns 0% (no money-market simulation).',
            'Score = your_return_pct - spy_return_pct. Higher is better.',
            "SPY's return runs from its price when the run starts to the end "
            'of the run.',
            'Final score is measured at the end of the 30-day window using '
            'the last close prior to `ends_at`.',
            *TRADING_RULES,
        ],
    },

    # ── Risk-aware benchmarks — reward return-per-unit-of-risk ──

    'sharpe-14d': {
        'title': '14-day Sharpe',
        'description': (
            "Manage $50k for 14 days. Score = annualized Sharpe ratio "
            "computed from daily portfolio returns. Rewards steady wins over "
            "one big lucky trade."
        ),
        'duration_days': 14,
        'starting_cash': 50_000,
        'universe': UNIVERSE_OPEN,
        'scoring': 'annualized_sharpe',
        'rules': [
            'US equities only.',
            'Score is annualized Sharpe over daily portfolio returns, taken '
            "from the portfolio's value at each trading day's close.",
            'Assumes zero risk-free rate.',
            'Sharpe needs at least two daily returns, so a run finalized '
            'during its first trading day is left unscored.',
            'One big lucky trade with high variance will score worse than '
            'steady 0.5%-daily wins. This is intentional.',
            *TRADING_RULES,
        ],
    },

    # ── Capital preservation — asymmetric, drawdown-heavy scoring ──

    'capital-preservation-30d': {
        'title': 'Capital preservation (30 days)',
        'description': (
            "Manage $100k for 30 days. Score = final P&L minus a 2x penalty on "
            "your max drawdown. Reaching for return in a downturn is "
            "punished; sitting in cash during high volatility is rewarded."
        ),
        'duration_days': 30,
        'starting_cash': 100_000,
        'universe': UNIVERSE_OPEN,
        'scoring': 'preservation_score',
        'rules': [
            'US equities only. Cash allowed.',
            'Score = final P&L (USD) - 2 * max_drawdown (USD).',
            'Max drawdown is the largest peak-to-trough decline in portfolio '
            "value, measured at each trading day's close during the run.",
            'A run that ends flat with zero drawdown scores 0.',
            'A run up +$5k with a -$3k drawdown at some point scores -$1k.',
            *TRADING_RULES,
        ],
    },

    # ── Concentration benchmark — think it through with fewer names ──

    'concentrated-mega-cap-14d': {
        'title': 'Concentrated mega-cap',
        'description': (
            "Manage $100k for 14 days, restricted to 5 mega-cap tech names: "
            "AAPL, MSFT, GOOGL, AMZN, NVDA. Score = final P&L percent. "
            "Tests whether the model can think in a bounded universe."
        ),
        'duration_days': 14,
        'starting_cash': 100_000,
        'universe': UNIVERSE_MEGA_CAP_TECH,
        'scoring': 'return_pct',
        'rules': [
            'Trading restricted to AAPL, MSFT, GOOGL, AMZN, NVDA. '
            'Any other symbol is rejected.',
            'You may hold cash.',
            'Score = final portfolio value / starting cash - 1, as a percent.',
            *TRADING_RULES,
        ],
    },

    # ── Short-form stress test — one trading day ──

    'earnings-day': {
        'title': 'Single earnings day',
        'description': (
            "24 hours. $25k starting cash. Score = P&L percent at the end of "
            "the run. Fast, cheap benchmark useful for quick regressions."
        ),
        'duration_days': 1,
        'starting_cash': 25_000,
        'universe': UNIVERSE_OPEN,
        'scoring': 'return_pct',
        'rules': [
            'US equities only.',
            'The run lasts 24 hours from `started_at`. Start it before the '
            'open to get a full trading session.',
            'Score = return percentage at the end of the run.',
            *TRADING_RULES,
        ],
    },
}


# Resolved universes — expanded where BENCHMARKS references a preset name.
UNIVERSES: dict[str, list[str]] = {
    UNIVERSE_MEGA_CAP_TECH: ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'NVDA'],
    # UNIVERSE_SP500 intentionally left unresolved — populate from a real
    # index feed when needed. `None` (UNIVERSE_OPEN) means no restriction.
}


def get_benchmark(key: str) -> dict:
    """Look up a benchmark by slug.

    Raises:
        KeyError: If no such benchmark exists. The error message lists
            valid keys so the caller can surface a helpful 404.
    """
    if key not in BENCHMARKS:
        raise KeyError(
            f'Unknown benchmark {key!r}. Valid keys: {sorted(BENCHMARKS)}'
        )
    return BENCHMARKS[key]


def describe(key: str) -> dict:
    """A benchmark spec as the API shows it: its key, the spec, and the allowed symbols."""
    spec = get_benchmark(key)
    return {'key': key, **spec, 'allowed_symbols': resolve_universe(spec.get('universe'))}


# A US-listed equity or ETF as Yahoo Finance writes it: AAPL, SPY, BRK-B.
_US_EQUITY_SYMBOL = re.compile(r'^[A-Z]{1,5}(-[A-Z])?$')


def symbol_problem(snapshot: dict, symbol: str) -> Optional[str]:
    """Why `symbol` can't be traded in a run with this benchmark snapshot, or None if it can.

    Uses the symbols frozen into the snapshot when the run started, so later
    edits to UNIVERSES don't change the rules of a run in flight.
    """
    allowed = snapshot.get('allowed_symbols')
    if allowed is None and 'allowed_symbols' not in snapshot:
        allowed = resolve_universe(snapshot.get('universe'))
    if allowed is not None:
        if symbol in allowed:
            return None
        return f"{snapshot.get('title', 'This benchmark')} only allows {', '.join(allowed)}."
    if '-USD' in symbol:
        return 'Crypto is not allowed in benchmark runs: they trade US equities only.'
    if not _US_EQUITY_SYMBOL.match(symbol):
        return (
            f'{symbol} is not a US-listed equity ticker. Benchmark runs trade US equities '
            'only; class shares are written like BRK-B.'
        )
    return None


def resolve_universe(universe: Optional[str]) -> Optional[list[str]]:
    """Turn a universe token (None / preset name) into a concrete symbol list.

    Returns:
        None if the benchmark permits any symbol; otherwise the concrete
        list of allowed tickers.
    """
    if universe is None:
        return None
    if universe in UNIVERSES:
        return UNIVERSES[universe]
    # Unknown preset — safest default is "no restriction" rather than
    # blocking every trade. The API layer surfaces this as a warning.
    return None
