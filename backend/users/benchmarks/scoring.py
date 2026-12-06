"""
Scoring for benchmark runs.

A scoring function turns a `RunReplay` (the run's valuation, rebuilt below)
into a `ScoreResult`. That result holds the score, the final value and P&L,
and a `details` dict. The dict is stored as `BenchmarkRun.scoring_details`
and shown to the agent. Higher scores are always better.

How a run is valued
-------------------
Scoring never reads the agent's live account. It replays the run:

1. The trades counted are the agent's trades from `started_at` up to the
   cutoff. The cutoff is the moment the run is finalized, or `ends_at` when
   the run is scored after its deadline. Trades outside that window don't
   count.
2. The replay starts from `starting_cash` with no positions, because starting
   a run resets the sandbox. A BUY spends its `total` and a SELL adds it back.
3. The portfolio is valued at the close (16:00 New York) of every US trading
   day in the window. SPY's daily bars give the trading days.
4. It is valued once more at the cutoff. When the agent finalizes early,
   live quotes are used. When the run is scored after its deadline, the last
   close before `ends_at` is used, as the benchmark rules say.

A symbol's price at a given moment is the latest known price at or before
that moment. It is either a daily close or the price of one of the agent's
own trades. Every position has one, because a trade opened it.

So every scoring function sees the same inputs: the final value, and a value
series. The series starts at `starting_cash`, has one point per trading-day
close and ends at the final value. Drawdown and Sharpe are measured on daily
closes, so intraday moves are not seen.

Add a scoring shape:
    1. Write a function that takes a RunReplay and returns a ScoreResult.
    2. Register it in `SCORING_FUNCTIONS`.
    3. Reference its name from `benchmarks/definitions.py`.
"""
from __future__ import annotations

import logging
from bisect import bisect_right
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Any, Callable, Optional, Protocol

from django.utils import timezone

from ..models import BenchmarkRun, Trade
from .market import NEW_YORK

logger = logging.getLogger(__name__)

SESSION_OPEN = time(9, 30)
SESSION_CLOSE = time(16, 0)
REFERENCE_SYMBOL = 'SPY'
CENT = Decimal('0.01')


class MarketData(Protocol):
    """The market data scoring needs. `market.StockServiceMarketData` is the real source."""

    def live_price(self, symbol: str) -> Optional[float]:
        """The current price, or None when the symbol can't be quoted."""

    def daily_closes(self, symbol: str, since: date) -> dict[date, float]:
        """Daily closes keyed by New York trading date, from `since` to today."""


@dataclass
class ScoreResult:
    """Return value of every scoring function."""
    score: Optional[float]      # higher is better; None if unscoreable
    portfolio_value: Decimal
    pnl: Decimal
    pnl_pct: float
    details: dict[str, Any]


def close_moment(day: date) -> datetime:
    """When `day`'s close is set: 16:00 New York time."""
    return datetime.combine(day, SESSION_CLOSE, tzinfo=NEW_YORK)


class _Prices:
    """Known prices of one symbol over time: daily closes and the agent's own fills."""

    def __init__(self) -> None:
        self._points: list[tuple[datetime, float]] = []
        self._times: Optional[list[datetime]] = None

    def add(self, when: datetime, price: float) -> None:
        self._points.append((when, price))
        self._times = None

    def at(self, when: datetime) -> Optional[float]:
        """The latest known price at or before `when`, or None if there is none."""
        if self._times is None:
            self._points.sort(key=lambda point: point[0])
            self._times = [point[0] for point in self._points]
        i = bisect_right(self._times, when)
        return self._points[i - 1][1] if i else None


@dataclass
class RunReplay:
    """A run's valuation, rebuilt from its trades and market data (see the module docstring)."""
    starting_cash: Decimal
    final_value: Decimal
    cash: Decimal
    positions: list[dict]
    values: list[Decimal]           # starting_cash, one value per trading-day close, final value
    value_times: list[str]
    cutoff: datetime
    finalized_early: bool
    trade_count: int
    reference: dict                 # SPY over the run: prices, where they came from, return
    warnings: list[str] = field(default_factory=list)

    @property
    def pnl(self) -> Decimal:
        return self.final_value - self.starting_cash

    @property
    def pnl_pct(self) -> float:
        return float(self.pnl / self.starting_cash) if self.starting_cash else 0.0

    @property
    def reference_return(self) -> Optional[float]:
        return self.reference.get('return_pct')

    def period_returns(self) -> list[float]:
        """The return from each point of the value series to the next."""
        return [float(b / a) - 1 for a, b in zip(self.values, self.values[1:]) if a > 0]

    def summary(self) -> dict:
        return {
            'cutoff': self.cutoff.isoformat(),
            'priced_with': 'live quotes' if self.finalized_early else 'last close before ends_at',
            'trades_in_run': self.trade_count,
            'cash': float(self.cash),
            'positions': self.positions,
            'value_series': [
                {'at': at, 'value': float(value)} for at, value in zip(self.value_times, self.values)
            ],
            'spy': self.reference,
            'warnings': self.warnings,
        }


def _session_since(last_close_day: date, cutoff: datetime) -> bool:
    """Whether a US session may have opened after `last_close_day`'s close and before `cutoff`.

    Weekends are known to be closed. Holidays are not known, so a weekday
    holiday counts as a session; it adds a point with no change in value.
    """
    local = cutoff.astimezone(NEW_YORK)
    day = last_close_day + timedelta(days=1)
    while day <= local.date():
        if day.weekday() < 5 and (day < local.date() or local.time() >= SESSION_OPEN):
            return True
        day += timedelta(days=1)
    return False


def _spy_over_run(
    run: BenchmarkRun,
    market: MarketData,
    spy: _Prices,
    cutoff: datetime,
    finalized_early: bool,
) -> dict:
    """SPY's price at the start and end of the run, and its return in between."""
    recorded = (run.reference_prices or {}).get(REFERENCE_SYMBOL) or {}
    try:
        start = float(recorded.get('price') or 0) or None
    except (TypeError, ValueError):
        start = None
    start_source = 'quote when the run started'
    if start is None:
        start = spy.at(run.started_at)
        start_source = 'last close before the run started'

    end = market.live_price(REFERENCE_SYMBOL) if finalized_early else None
    end_source = 'live quote'
    if end is None:
        end = spy.at(cutoff)
        end_source = 'last close before finalizing' if finalized_early else 'last close before ends_at'

    return {
        'start_price': start,
        'start_source': start_source,
        'end_price': end,
        'end_source': end_source,
        'return_pct': (end / start - 1) if start and end else None,
    }


def replay_run(run: BenchmarkRun, market: MarketData, now: Optional[datetime] = None) -> RunReplay:
    """Rebuild a run's value from its trades and market data. See the module docstring."""
    now = now or timezone.now()
    finalized_early = now < run.ends_at
    cutoff = now if finalized_early else run.ends_at
    starting_cash = Decimal(run.starting_cash)
    warnings: list[str] = []

    trades = list(
        Trade.objects
        .filter(user=run.agent, executed_at__gte=run.started_at, executed_at__lte=cutoff)
        .order_by('executed_at')
    )
    traded = sorted({t.symbol for t in trades})
    start_day = run.started_at.astimezone(NEW_YORK).date()

    # SPY reaches back a week, so the last close before the start is known.
    wanted = {REFERENCE_SYMBOL: start_day - timedelta(days=7)}
    for symbol in traded:
        wanted.setdefault(symbol, start_day)
    prices: dict[str, _Prices] = defaultdict(_Prices)
    closes: dict[str, dict[date, float]] = {}
    for symbol, since in wanted.items():
        closes[symbol] = market.daily_closes(symbol, since) or {}
        for day, close in closes[symbol].items():
            prices[symbol].add(close_moment(day), close)
    for t in trades:
        prices[t.symbol].add(t.executed_at, float(t.price))

    no_history = [s for s in traded if not closes.get(s)]
    if no_history:
        warnings.append(
            f"No daily closes for {', '.join(no_history)}; valued at the agent's own trade prices."
        )
    calendar = set(closes[REFERENCE_SYMBOL])
    if not calendar:
        warnings.append('No SPY history, so the trading days come from the traded symbols.')
        for symbol in traded:
            calendar.update(closes.get(symbol, {}))
    trading_days = sorted(day for day in calendar if run.started_at < close_moment(day) <= cutoff)

    cash = starting_cash
    shares: dict[str, Decimal] = defaultdict(Decimal)

    def apply(trade: Trade) -> None:
        nonlocal cash
        if trade.trade_type == 'BUY':
            cash -= Decimal(trade.total)
            shares[trade.symbol] += Decimal(trade.shares)
        else:
            cash += Decimal(trade.total)
            shares[trade.symbol] -= Decimal(trade.shares)

    def value_at(moment: datetime) -> Decimal:
        total = cash
        for symbol, quantity in shares.items():
            if quantity:
                total += Decimal(str(prices[symbol].at(moment) or 0)) * quantity
        return total.quantize(CENT)

    values = [starting_cash]
    value_times = [run.started_at.isoformat()]
    applied = 0
    for day in trading_days:
        moment = close_moment(day)
        while applied < len(trades) and trades[applied].executed_at <= moment:
            apply(trades[applied])
            applied += 1
        values.append(value_at(moment))
        value_times.append(moment.isoformat())
    for trade in trades[applied:]:
        apply(trade)

    final_value = cash
    positions = []
    for symbol in sorted(s for s, quantity in shares.items() if quantity):
        quantity = shares[symbol]
        price = market.live_price(symbol) if finalized_early else None
        source = 'live quote'
        if price is None:
            price = prices[symbol].at(cutoff) or 0.0
            source = 'last known price'
            if finalized_early:
                warnings.append(f'No live quote for {symbol}; used its last known price.')
        value = Decimal(str(price)) * quantity
        final_value += value
        positions.append({
            'symbol': symbol,
            'quantity': float(quantity),
            'price': price,
            'value': float(value.quantize(CENT)),
            'priced_with': source,
        })
    final_value = final_value.quantize(CENT)

    # The final value closes the series. With no session since the last close
    # (an evening or a weekend) it is that close's value, so it takes its place.
    if trading_days and not _session_since(trading_days[-1], cutoff):
        values[-1] = final_value
        value_times[-1] = cutoff.isoformat()
    else:
        values.append(final_value)
        value_times.append(cutoff.isoformat())

    return RunReplay(
        starting_cash=starting_cash,
        final_value=final_value,
        cash=cash.quantize(CENT),
        positions=positions,
        values=values,
        value_times=value_times,
        cutoff=cutoff,
        finalized_early=finalized_early,
        trade_count=len(trades),
        reference=_spy_over_run(run, market, prices[REFERENCE_SYMBOL], cutoff, finalized_early),
        warnings=warnings,
    )


# ---------------------------------------------------------------------------
# Scoring functions
# ---------------------------------------------------------------------------


def _result(replay: RunReplay, score: Optional[float], **details: Any) -> ScoreResult:
    return ScoreResult(
        score=score,
        portfolio_value=replay.final_value,
        pnl=replay.pnl,
        pnl_pct=replay.pnl_pct,
        details={**details, 'valuation': replay.summary()},
    )


def score_return_pct(replay: RunReplay) -> ScoreResult:
    """Final return, as a percent."""
    return _result(replay, replay.pnl_pct * 100, formula='final_return_pct', return_pct=replay.pnl_pct)


def score_excess_return_vs_spy(replay: RunReplay) -> ScoreResult:
    """The run's return minus SPY's return over the same window, in percentage points."""
    spy = replay.reference_return
    if spy is None:
        return _result(
            replay, None,
            formula='return_pct - spy_return_pct',
            agent_return_pct=replay.pnl_pct,
            error="SPY's price for the start or the end of the run is not available",
        )
    excess = replay.pnl_pct - spy
    return _result(
        replay, excess * 100,
        formula='return_pct - spy_return_pct',
        agent_return_pct=replay.pnl_pct,
        spy_return_pct=spy,
        excess_return_pct=excess,
    )


def score_annualized_sharpe(replay: RunReplay) -> ScoreResult:
    """Annualized Sharpe of the daily returns, with a zero risk-free rate."""
    returns = replay.period_returns()
    if len(returns) < 2:
        return _result(
            replay, None,
            formula='(mean(daily_returns) / std(daily_returns)) * sqrt(252)',
            daily_return_count=len(returns),
            error="Sharpe needs at least 2 daily returns, so it can't score a run finalized during its first trading day",
        )
    mean = sum(returns) / len(returns)
    variance = sum((r - mean) ** 2 for r in returns) / (len(returns) - 1)
    std = variance ** 0.5
    # Trading-day annualization factor: sqrt(252).
    sharpe = 0.0 if std == 0 else (mean / std) * (252 ** 0.5)
    return _result(
        replay, sharpe,
        formula='(mean(daily_returns) / std(daily_returns)) * sqrt(252)',
        daily_return_count=len(returns),
        mean_daily_return=mean,
        std_daily_return=std,
        sharpe_annualized=sharpe,
    )


def score_preservation(replay: RunReplay) -> ScoreResult:
    """Final P&L (USD) minus twice the largest peak-to-trough fall of the value series (USD)."""
    peak = replay.values[0]
    max_drawdown = Decimal('0')
    for value in replay.values[1:]:
        peak = max(peak, value)
        max_drawdown = max(max_drawdown, peak - value)
    score = float(replay.pnl) - 2 * float(max_drawdown)
    return _result(
        replay, score,
        formula='pnl - 2 * max_drawdown',
        final_pnl_usd=float(replay.pnl),
        max_drawdown_usd=float(max_drawdown),
    )


# ---------------------------------------------------------------------------
# Registry: scoring names from definitions.py → functions
# ---------------------------------------------------------------------------

SCORING_FUNCTIONS: dict[str, Callable[[RunReplay], ScoreResult]] = {
    'return_pct': score_return_pct,
    'excess_return_vs_spy': score_excess_return_vs_spy,
    'annualized_sharpe': score_annualized_sharpe,
    'preservation_score': score_preservation,
}


def score_run(run: BenchmarkRun, market: MarketData, now: Optional[datetime] = None) -> ScoreResult:
    """Score a run with the function named in its benchmark snapshot.

    The snapshot, not the live definitions, picks the function, so editing
    definitions.py never changes how an old run is scored.

    Args:
        run: The run to score.
        market: Source of live quotes and daily closes.
        now: When the run is being finalized. Defaults to the current time.
            Before `ends_at` this is an early finalize, priced with live quotes.
    """
    scoring_name = run.benchmark_snapshot.get('scoring', 'return_pct')
    replay = replay_run(run, market, now)
    fn = SCORING_FUNCTIONS.get(scoring_name)
    if fn is None:
        logger.error('score_run: unknown scoring function %r on run %s', scoring_name, run.id)
        return _result(replay, None, error=f'unknown scoring function {scoring_name!r}')
    logger.info('score_run: run=%s scoring=%s', run.id, scoring_name)
    return fn(replay)
