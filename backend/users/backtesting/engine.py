"""
Backtesting engine — simulates strategy execution bar-by-bar on OHLCV data.
Uses pandas for vectorised indicator computation, then iterates for trade logic.

How fills work, so results aren't flattering:
- A signal is read on a bar's close and filled at the NEXT bar's open. Acting
  on the same close the signal was computed from would need knowledge of the
  close before it happened.
- Every fill pays a commission, and market fills (entries, signal exits,
  stops) also pay slippage. Both are percentages, set in config["costs"].
- A stop fills at the stop price, or at the open when the bar opens past it
  (a gap). A take-profit fills at its price, or at the better open on a gap.
  When one bar touches both, the stop is assumed to have come first.
- Buy-and-hold buys at the first open and sells at the last close with the
  same costs, so the comparison is like for like.
"""

from __future__ import annotations

import logging
import math
from dataclasses import dataclass
from typing import Optional

import numpy as np
import pandas as pd
import yfinance as yf

from .indicators import compute_indicator

logger = logging.getLogger(__name__)

DEFAULT_COMMISSION_PERCENT = 0.1
DEFAULT_SLIPPAGE_PERCENT = 0.05
MAX_COST_PERCENT = 5.0


def trading_costs(config: dict) -> tuple[float, float]:
    """(commission, slippage) as fractions, from config["costs"], each kept within 0 to 5%."""
    costs = config.get("costs") or {}

    def pct(name, default):
        try:
            value = float(costs.get(name, default))
        except (TypeError, ValueError):
            value = default
        return min(max(value, 0.0), MAX_COST_PERCENT) / 100

    return pct("commissionPercent", DEFAULT_COMMISSION_PERCENT), pct("slippagePercent", DEFAULT_SLIPPAGE_PERCENT)


# ── Data classes ─────────────────────────────────────────────────

@dataclass
class TradeEntry:
    entry_date: str = ""
    exit_date: str = ""
    entry_price: float = 0.0
    exit_price: float = 0.0
    shares: int = 0
    pnl: float = 0.0
    pnl_percent: float = 0.0
    direction: str = "LONG"
    exit_reason: str = "SIGNAL"  # SIGNAL | STOP_LOSS | TAKE_PROFIT | END_OF_DATA
    holding_bars: int = 0
    costs: float = 0.0           # commission paid on both fills; already taken out of pnl


@dataclass
class Position:
    direction: str = "LONG"
    entry_bar: int = 0
    entry_price: float = 0.0
    shares: int = 0
    stop_loss: Optional[float] = None
    take_profit: Optional[float] = None
    trailing_stop: Optional[float] = None
    trailing_extreme: Optional[float] = None
    entry_commission: float = 0.0


# ── Main entry point ─────────────────────────────────────────────

def run_backtest(
    strategy_config: dict,
    symbol: str,
    start_date: str,
    end_date: str,
    initial_capital: float = 100_000,
) -> dict:
    """
    Run a full backtest and return results dict.

    Parameters
    ----------
    strategy_config : dict   – parsed strategy JSON (indicators, conditions, sizing, etc.)
    symbol          : str    – ticker symbol (e.g. "AAPL", "RELIANCE.NS", "BTC-USD")
    start_date      : str    – "YYYY-MM-DD"
    end_date        : str    – "YYYY-MM-DD"
    initial_capital : float  – starting cash

    Returns
    -------
    dict with keys: equity_curve, trades, statistics, monthly_returns, indicator_data, price_data
    """

    # 1. Fetch historical OHLCV ------------------------------------------------
    try:
        df = _fetch_data(symbol, start_date, end_date)
    except Exception as error:
        logger.warning("backtest: price history for %s failed", symbol, exc_info=True)
        return {"error": f"Couldn't load price history for {symbol}: {error}"}
    if df is None or len(df) < 10:
        found = len(df) if df is not None else 0
        return {"error": f"{symbol} has {found} trading day{'s' if found != 1 else ''} of prices between "
                         f"{start_date} and {end_date}; a backtest needs at least 10. "
                         f"If it listed recently, pick dates after its listing."}

    # 2. Compute indicators ----------------------------------------------------
    indicator_series: dict[str, pd.Series] = {}
    for ind_cfg in strategy_config.get("indicators", []):
        computed = compute_indicator(ind_cfg, df)
        indicator_series.update(computed)

    # Also expose price columns as indicator keys
    indicator_series["PRICE"] = df["close"]
    indicator_series["OPEN"] = df["open"]
    indicator_series["HIGH"] = df["high"]
    indicator_series["LOW"] = df["low"]
    indicator_series["VOLUME"] = df["volume"]

    # 3. Simulate bar-by-bar ---------------------------------------------------
    commission, slippage = trading_costs(strategy_config)
    cash = initial_capital
    position: Optional[Position] = None
    trades: list[TradeEntry] = []
    equity_curve: list[dict] = []
    peak_equity = initial_capital
    cooldown_until = -1
    pending: Optional[str] = None       # "ENTRY" or "EXIT", decided on the last close, filled at this open

    dates = df.index.tolist()
    opens = df["open"].values
    closes = df["close"].values
    highs = df["high"].values
    lows = df["low"].values

    entry_cond = strategy_config.get("entryConditions", {})
    exit_cond = strategy_config.get("exitConditions", {})
    sizing_cfg = strategy_config.get("positionSizing", {"method": "PERCENT_PORTFOLIO", "value": 10})
    sl_cfg = strategy_config.get("stopLoss")
    tp_cfg = strategy_config.get("takeProfit")
    direction_pref = strategy_config.get("tradeDirection", "LONG")
    cooldown_bars = strategy_config.get("cooldownBars", 0)

    n = len(df)

    def close_at(fill_price, bar, reason):
        nonlocal cash, position, cooldown_until
        exit_commission = position.shares * fill_price * commission
        trades.append(_close_position(position, fill_price, dates[bar], bar, reason, dates,
                                      costs=position.entry_commission + exit_commission))
        cash += _realise_cash(position, fill_price) - exit_commission
        position = None
        cooldown_until = bar + cooldown_bars

    for i in range(n):
        # ── Orders decided on the previous close fill at this open ──
        if pending == "EXIT" and position:
            close_at(_slipped(opens[i], position.direction, selling=True, slippage=slippage), i, "SIGNAL")
        elif pending == "ENTRY" and position is None:
            direction = direction_pref if direction_pref != "BOTH" else "LONG"
            fill = _slipped(opens[i], direction, selling=False, slippage=slippage)
            shares = _calc_shares(sizing_cfg, cash, fill, trades, sl_cfg, commission)
            if shares > 0:
                entry_commission = shares * fill * commission
                cash -= shares * fill + entry_commission
                position = Position(direction=direction, entry_bar=i, entry_price=fill,
                                    shares=shares, entry_commission=entry_commission)
                _apply_exit_levels(position, sl_cfg, tp_cfg)
        pending = None

        # ── Stops and targets during the bar ──
        if position:
            exit_info = _check_sl_tp(position, opens[i], highs[i], lows[i])
            if exit_info:
                fill = exit_info["price"]
                if exit_info["reason"] == "STOP_LOSS":       # a stop becomes a market order
                    fill = _slipped(fill, position.direction, selling=True, slippage=slippage)
                close_at(fill, i, exit_info["reason"])
            elif position.trailing_stop is not None:
                trail = (sl_cfg["value"] / 100) if sl_cfg else 0.05
                if position.direction == "LONG" and highs[i] > (position.trailing_extreme or 0):
                    position.trailing_extreme = highs[i]
                    position.trailing_stop = highs[i] * (1 - trail)
                elif position.direction == "SHORT" and lows[i] < (position.trailing_extreme or float("inf")):
                    position.trailing_extreme = lows[i]
                    position.trailing_stop = lows[i] * (1 + trail)

        # ── Equity at this close ──
        price = closes[i]
        equity = cash
        if position:
            equity += _realise_cash(position, price)
        if equity > peak_equity:
            peak_equity = equity
        dd = peak_equity - equity
        dd_pct = (dd / peak_equity * 100) if peak_equity > 0 else 0.0
        equity_curve.append({
            "date": str(dates[i])[:10],
            "equity": round(equity, 2),
            "drawdown": round(dd, 2),
            "drawdownPercent": round(dd_pct, 4),
        })

        # ── Signals on this close, for the next open ──
        if i >= n - 1:
            continue
        if position and _evaluate_conditions(exit_cond, indicator_series, i):
            pending = "EXIT"
        elif position is None and i > cooldown_until and _evaluate_conditions(entry_cond, indicator_series, i):
            pending = "ENTRY"

    # Close remaining position at the last close
    if position:
        close_at(_slipped(closes[-1], position.direction, selling=True, slippage=slippage), n - 1, "END_OF_DATA")
        if equity_curve:
            last = equity_curve[-1]
            last["equity"] = round(cash, 2)
            peak_equity = max(peak_equity, cash)
            last["drawdown"] = round(peak_equity - cash, 2)
            last["drawdownPercent"] = round((peak_equity - cash) / peak_equity * 100, 4) if peak_equity > 0 else 0.0

    # 4. Compute statistics ----------------------------------------------------
    statistics = _compute_statistics(trades, equity_curve, initial_capital, n)
    bh_final = _buy_and_hold(opens, closes, initial_capital, commission, slippage)
    statistics["buyAndHoldReturn"] = round(bh_final - initial_capital, 2)
    statistics["buyAndHoldReturnPercent"] = round((bh_final - initial_capital) / initial_capital * 100, 2)
    statistics["costs"] = {"commissionPercent": round(commission * 100, 4),
                           "slippagePercent": round(slippage * 100, 4),
                           "commissionPaid": round(sum(t.costs for t in trades), 2)}
    statistics["fills"] = "next_open"
    # The dates the prices actually cover. A stock that listed after the chosen start date
    # is tested from its first day, and the results say so.
    statistics["dataStart"] = df.index[0].strftime("%Y-%m-%d")
    statistics["dataEnd"] = df.index[-1].strftime("%Y-%m-%d")
    monthly_returns = _compute_monthly_returns(equity_curve)

    # 5. Format indicator data for charts --------------------------------------
    indicator_data = {}
    skip = {"PRICE", "OPEN", "HIGH", "LOW", "VOLUME"}
    for key, series in indicator_series.items():
        if key in skip:
            continue
        vals = []
        for idx_val, val in zip(dates, series.values):
            if not (np.isnan(val) if isinstance(val, float) else pd.isna(val)):
                vals.append({"date": str(idx_val)[:10], "value": round(float(val), 6)})
        indicator_data[key] = vals

    price_data = [
        {"date": str(d)[:10], "open": round(float(o), 2), "high": round(float(h), 2),
         "low": round(float(l), 2), "close": round(float(c), 2), "volume": int(v)}
        for d, o, h, l, c, v in zip(
            dates, df["open"].values, df["high"].values, df["low"].values,
            df["close"].values, df["volume"].values
        )
    ]

    return {
        "equityCurve": equity_curve,
        "trades": [_trade_to_camel(t) for t in trades],
        "statistics": statistics,
        "monthlyReturns": monthly_returns,
        "indicatorData": indicator_data,
        "priceData": price_data,
    }


def _trade_to_camel(t: TradeEntry) -> dict:
    """Emit a TradeEntry as camelCase for direct frontend consumption."""
    return {
        "entryDate":    t.entry_date,
        "exitDate":     t.exit_date,
        "entryPrice":   t.entry_price,
        "exitPrice":    t.exit_price,
        "shares":       t.shares,
        "pnl":          t.pnl,
        "pnlPercent":   t.pnl_percent,
        "direction":    t.direction,
        "exitReason":   t.exit_reason,
        "holdingBars":  t.holding_bars,
        "costs":        t.costs,
    }


# ── Data fetching ────────────────────────────────────────────────

def _fetch_data(symbol: str, start: str, end: str) -> Optional[pd.DataFrame]:
    """Daily bars, or None when there are none. Raises when the download itself fails."""
    ticker = yf.Ticker(symbol)
    df = ticker.history(start=start, end=end, interval="1d")
    if df is None or df.empty:
        return None
    df.columns = [c.lower() for c in df.columns]
    df = df[["open", "high", "low", "close", "volume"]].dropna(subset=["open", "close"])
    return df


# ── Condition evaluation ─────────────────────────────────────────

def _evaluate_conditions(group: dict, indicators: dict[str, pd.Series], bar: int) -> bool:
    rules = group.get("rules", [])
    if not rules:
        return False

    logic = group.get("logic", "AND")
    results = [_eval_rule(r, indicators, bar) for r in rules]

    return all(results) if logic == "AND" else any(results)


def _eval_rule(rule: dict, indicators: dict[str, pd.Series], bar: int) -> bool:
    left_key = rule.get("leftOperand", "PRICE")
    left_series = indicators.get(left_key)
    if left_series is None or bar >= len(left_series):
        return False

    left_val = float(left_series.iloc[bar])
    if np.isnan(left_val):
        return False

    left_prev = float(left_series.iloc[bar - 1]) if bar > 0 else np.nan

    # Right side
    right_type = rule.get("rightType", "NUMBER")
    right_raw = rule.get("rightValue", 0)

    if right_type == "NUMBER":
        right_val = float(right_raw)
        right_prev = right_val
    else:
        right_key = "PRICE" if right_type == "PRICE" else str(right_raw)
        right_series = indicators.get(right_key)
        if right_series is None or bar >= len(right_series):
            return False
        right_val = float(right_series.iloc[bar])
        right_prev = float(right_series.iloc[bar - 1]) if bar > 0 else np.nan
        if np.isnan(right_val):
            return False

    op = rule.get("operator", "GREATER_THAN")
    if op == "LESS_THAN":
        return left_val < right_val
    elif op == "GREATER_THAN":
        return left_val > right_val
    elif op == "LESS_EQUAL":
        return left_val <= right_val
    elif op == "GREATER_EQUAL":
        return left_val >= right_val
    elif op == "EQUALS":
        return abs(left_val - right_val) < 0.0001
    elif op == "CROSSES_ABOVE":
        return not np.isnan(left_prev) and not np.isnan(right_prev) and left_prev <= right_prev and left_val > right_val
    elif op == "CROSSES_BELOW":
        return not np.isnan(left_prev) and not np.isnan(right_prev) and left_prev >= right_prev and left_val < right_val
    return False


# ── Position helpers ─────────────────────────────────────────────

def _slipped(price: float, direction: str, *, selling: bool, slippage: float) -> float:
    """The price a market order gets: worse than `price` by the slippage, in the trade's direction.

    A LONG entry buys and its exit sells; a SHORT entry sells and its exit buys.
    """
    sells = selling if direction == "LONG" else not selling
    return price * (1 - slippage) if sells else price * (1 + slippage)


def stop_distance(sl_cfg: Optional[dict], price: float) -> float:
    """The stop's distance below the entry as a fraction, for PERCENT_RISK sizing. 5% when there is no stop."""
    if sl_cfg:
        sl_type = sl_cfg.get("type", "PERCENT")
        value = float(sl_cfg.get("value", 5) or 0)
        if sl_type in ("PERCENT", "TRAILING_PERCENT") and value > 0:
            return value / 100
        if sl_type == "FIXED_PRICE" and 0 < value < price:
            return (price - value) / price
    return 0.05


def _calc_shares(cfg: dict, cash: float, price: float, past_trades: list[TradeEntry],
                 sl_cfg: Optional[dict] = None, commission: float = 0.0) -> int:
    method = cfg.get("method", "PERCENT_PORTFOLIO")
    value = cfg.get("value", 10)

    if method == "FIXED_AMOUNT":
        amount = min(value, cash)
    elif method == "PERCENT_PORTFOLIO":
        amount = cash * (value / 100)
    elif method == "PERCENT_RISK":
        # Risk `value`% of the account between the entry and the stop.
        amount = min(cash * (value / 100) / stop_distance(sl_cfg, price), cash)
    elif method == "KELLY_CRITERION":
        # Half-Kelly from the trades so far, capped at 25% of cash. The first 5 trades use
        # 10%, since there is nothing to estimate from yet.
        if len(past_trades) < 5:
            amount = cash * 0.1
        else:
            wins = [t for t in past_trades if t.pnl > 0]
            losses = [t for t in past_trades if t.pnl <= 0]
            wr = len(wins) / len(past_trades)
            if not wins:
                kelly = 0.0          # no edge to size from
            elif not losses:
                kelly = 1.0          # capped below
            else:
                avg_w = float(np.mean([t.pnl_percent for t in wins]))
                avg_l = float(np.mean([abs(t.pnl_percent) for t in losses]))
                kelly = wr - (1 - wr) / (avg_w / avg_l) if avg_w > 0 and avg_l > 0 else 0.0
            amount = cash * max(0.0, min(kelly * 0.5, 0.25))
    else:
        amount = cash * 0.1

    if price <= 0:
        return 0
    # The commission comes on top, and the whole cost has to fit in the cash.
    return int(min(amount, cash / (1 + commission)) / price)


def _apply_exit_levels(pos: Position, sl_cfg: Optional[dict], tp_cfg: Optional[dict]):
    if sl_cfg:
        sl_type = sl_cfg.get("type", "PERCENT")
        sl_val = sl_cfg.get("value", 5)
        if sl_type == "PERCENT":
            pos.stop_loss = pos.entry_price * (1 - sl_val / 100) if pos.direction == "LONG" else pos.entry_price * (1 + sl_val / 100)
        elif sl_type == "TRAILING_PERCENT":
            pos.trailing_stop = pos.entry_price * (1 - sl_val / 100) if pos.direction == "LONG" else pos.entry_price * (1 + sl_val / 100)
            pos.trailing_extreme = pos.entry_price
        elif sl_type == "FIXED_PRICE":
            pos.stop_loss = sl_val

    if tp_cfg:
        tp_type = tp_cfg.get("type", "PERCENT")
        tp_val = tp_cfg.get("value", 15)
        if tp_type == "PERCENT":
            pos.take_profit = pos.entry_price * (1 + tp_val / 100) if pos.direction == "LONG" else pos.entry_price * (1 - tp_val / 100)
        elif tp_type == "RISK_REWARD_RATIO" and pos.stop_loss:
            risk = abs(pos.entry_price - pos.stop_loss)
            pos.take_profit = pos.entry_price + risk * tp_val if pos.direction == "LONG" else pos.entry_price - risk * tp_val
        elif tp_type == "FIXED_PRICE":
            pos.take_profit = tp_val


def _check_sl_tp(pos: Position, open_: float, high: float, low: float) -> Optional[dict]:
    """The stop or target hit during a bar, with its fill. A bar that opens past one fills at the open."""
    effective_stop = pos.trailing_stop if pos.trailing_stop is not None else pos.stop_loss
    if pos.direction == "LONG":
        if effective_stop and low <= effective_stop:
            return {"price": min(open_, effective_stop), "reason": "STOP_LOSS"}
        if pos.take_profit and high >= pos.take_profit:
            return {"price": max(open_, pos.take_profit), "reason": "TAKE_PROFIT"}
    else:
        if effective_stop and high >= effective_stop:
            return {"price": max(open_, effective_stop), "reason": "STOP_LOSS"}
        if pos.take_profit and low <= pos.take_profit:
            return {"price": min(open_, pos.take_profit), "reason": "TAKE_PROFIT"}
    return None


def _realise_cash(pos: Position, exit_price: float) -> float:
    if pos.direction == "LONG":
        return pos.shares * exit_price
    else:
        return pos.shares * (2 * pos.entry_price - exit_price)


def _close_position(pos: Position, exit_price: float, exit_date, exit_bar: int, reason: str, dates,
                    costs: float = 0.0) -> TradeEntry:
    gross = (exit_price - pos.entry_price) * pos.shares if pos.direction == "LONG" else (pos.entry_price - exit_price) * pos.shares
    pnl = gross - costs
    pnl_pct = (pnl / (pos.entry_price * pos.shares) * 100) if pos.entry_price * pos.shares > 0 else 0
    entry_date = str(dates[pos.entry_bar])[:10] if pos.entry_bar < len(dates) else ""
    return TradeEntry(
        entry_date=entry_date,
        exit_date=str(exit_date)[:10],
        entry_price=round(pos.entry_price, 2),
        exit_price=round(exit_price, 2),
        shares=pos.shares,
        pnl=round(pnl, 2),
        pnl_percent=round(pnl_pct, 2),
        direction=pos.direction,
        exit_reason=reason,
        holding_bars=exit_bar - pos.entry_bar,
        costs=round(costs, 2),
    )


def _buy_and_hold(opens, closes, initial_capital: float, commission: float, slippage: float) -> float:
    """What the capital ends at when it buys at the first open and sells at the last close, with the same costs."""
    buy = opens[0] * (1 + slippage)
    shares = int(initial_capital / (buy * (1 + commission))) if buy > 0 else 0
    cash = initial_capital - shares * buy * (1 + commission)
    sell = closes[-1] * (1 - slippage)
    return cash + shares * sell * (1 - commission)


# ── Statistics ───────────────────────────────────────────────────

def _compute_statistics(trades: list[TradeEntry], equity_curve: list[dict], initial_capital: float, n_bars: int) -> dict:
    final = equity_curve[-1]["equity"] if equity_curve else initial_capital
    total_return = final - initial_capital
    total_return_pct = (total_return / initial_capital * 100) if initial_capital > 0 else 0

    # Calendar time, so a crypto year (365 bars) and a stock year (252) both count as one year.
    if len(equity_curve) > 1:
        days = (pd.Timestamp(equity_curve[-1]["date"]) - pd.Timestamp(equity_curve[0]["date"])).days
    else:
        days = 0
    years = days / 365.25
    cagr = ((final / initial_capital) ** (1 / years) - 1) * 100 if years > 0 and initial_capital > 0 and final > 0 else 0

    # Sharpe / Sortino
    equities = [e["equity"] for e in equity_curve]
    if len(equities) > 1:
        daily_ret = np.diff(equities) / np.array(equities[:-1])
        avg_r = np.mean(daily_ret)
        std_r = np.std(daily_ret, ddof=1) if len(daily_ret) > 1 else 0
        sharpe = (avg_r / std_r * math.sqrt(252)) if std_r > 0 else 0
        neg_ret = daily_ret[daily_ret < 0]
        ds = np.sqrt(np.mean(neg_ret ** 2)) if len(neg_ret) > 0 else 0
        sortino = (avg_r / ds * math.sqrt(252)) if ds > 0 else 0
    else:
        sharpe = sortino = 0

    max_dd = max((e["drawdown"] for e in equity_curve), default=0)
    max_dd_pct = max((e["drawdownPercent"] for e in equity_curve), default=0)

    wins = [t for t in trades if t.pnl > 0]
    losses = [t for t in trades if t.pnl <= 0]
    win_rate = (len(wins) / len(trades) * 100) if trades else None     # None: no trades to judge
    total_wins = sum(t.pnl for t in wins)
    total_losses = abs(sum(t.pnl for t in losses))
    pf = (total_wins / total_losses) if total_losses > 0 else (float("inf") if total_wins > 0 else 0)

    avg_win = (total_wins / len(wins)) if wins else 0
    avg_loss = (total_losses / len(losses)) if losses else 0
    avg_win_pct = (sum(t.pnl_percent for t in wins) / len(wins)) if wins else 0
    avg_loss_pct = (abs(sum(t.pnl_percent for t in losses)) / len(losses)) if losses else 0
    avg_hold = (sum(t.holding_bars for t in trades) / len(trades)) if trades else 0
    largest_win = max((t.pnl for t in wins), default=0)
    largest_loss = max((abs(t.pnl) for t in losses), default=0)

    max_cw = max_cl = cw = cl = 0
    for t in trades:
        if t.pnl > 0:
            cw += 1; cl = 0; max_cw = max(max_cw, cw)
        else:
            cl += 1; cw = 0; max_cl = max(max_cl, cl)

    bars_in = sum(t.holding_bars for t in trades)
    exposure = (bars_in / n_bars * 100) if n_bars > 0 else 0

    return {
        "totalReturn": round(total_return, 2),
        "totalReturnPercent": round(total_return_pct, 2),
        "cagr": round(cagr, 2),
        "sharpeRatio": round(sharpe, 2),
        "sortinoRatio": round(sortino, 2),
        "maxDrawdown": round(max_dd, 2),
        "maxDrawdownPercent": round(max_dd_pct, 2),
        "winRate": round(win_rate, 2) if win_rate is not None else None,
        "profitFactor": round(pf, 2) if pf != float("inf") else 9999,
        "totalTrades": len(trades),
        "winningTrades": len(wins),
        "losingTrades": len(losses),
        "avgWin": round(avg_win, 2),
        "avgLoss": round(avg_loss, 2),
        "avgWinPercent": round(avg_win_pct, 2),
        "avgLossPercent": round(avg_loss_pct, 2),
        "avgHoldingBars": round(avg_hold, 1),
        "largestWin": round(largest_win, 2),
        "largestLoss": round(largest_loss, 2),
        "consecutiveWins": max_cw,
        "consecutiveLosses": max_cl,
        "exposurePercent": round(exposure, 1),
    }


def _compute_monthly_returns(equity_curve: list[dict]) -> list[dict]:
    if not equity_curve:
        return []
    months: dict[str, dict] = {}
    for pt in equity_curve:
        key = pt["date"][:7]
        entry = months.get(key)
        if not entry:
            months[key] = {"start": pt["equity"], "end": pt["equity"]}
        else:
            entry["end"] = pt["equity"]

    results = []
    prev_end = equity_curve[0]["equity"]
    for key, data in months.items():
        year, month = key.split("-")
        ret = ((data["end"] - prev_end) / prev_end * 100) if prev_end > 0 else 0
        results.append({"year": int(year), "month": int(month), "returnPercent": round(ret, 2)})
        prev_end = data["end"]
    return results
