"""
Trading behavior scoring across 5 dimensions.
Produces a radar-chart-friendly score object.

Every dimension starts from a stated base and moves by stated points, one
factor at a time, so the app can show exactly why a score is what it is. A
dimension with nothing to judge yet has no score (None) instead of a made-up
middle value, and the overall grade waits until there is enough history.
"""

from __future__ import annotations

from .money import format_money, holding_value, trade_amount, trade_fx

MIN_TRADES_TO_SCORE = 3
MIN_TRADES_TO_GRADE = 10
MIN_SELLS_TO_GRADE = 3

DIMENSIONS = ("riskManagement", "timing", "discipline", "diversification", "performance")


class _Dimension:
    """A score built from a base and named adjustments."""

    def __init__(self, base: int):
        self.base = base
        self.factors: list[dict] = []

    def add(self, points: int, text: str):
        self.factors.append({"text": text, "points": points})

    def note(self, text: str):
        """A remark that doesn't change the score."""
        self.factors.append({"text": text, "points": 0})

    def result(self) -> dict:
        score = _clamp(self.base + sum(f["points"] for f in self.factors))
        return {"score": score, "base": self.base, "factors": self.factors,
                "reasons": [f["text"] for f in self.factors]}

    @staticmethod
    def unscored(why: str) -> dict:
        return {"score": None, "base": None, "factors": [], "reasons": [why]}



def _count(n, word):
    return f"{n} {word}" + ("" if n == 1 else "s")

def compute_trading_score(trades: list[dict], holdings: list[dict], patterns: list[dict],
                          buying_power: float, initial_balance: float, currency: str = 'USD') -> dict:
    """
    Score user across 5 dimensions (0-100 each, or None when there's nothing to judge yet):
    - Risk Management
    - Timing
    - Discipline
    - Diversification
    - Performance

    Returns dict with scores, the overall score and, once there is enough history, a grade.
    """
    if len(trades) < MIN_TRADES_TO_SCORE:
        return {
            "hasData": False,
            "message": f"Need at least {MIN_TRADES_TO_SCORE} trades for scoring.",
        }

    buys = [t for t in trades if t["trade_type"] == "BUY"]
    sells = [t for t in trades if t["trade_type"] == "SELL"]
    sorted_trades = sorted(trades, key=lambda t: t["executed_at"])

    scores = {
        "riskManagement": _score_risk_management(trades, holdings, patterns, buying_power),
        "timing": _score_timing(sells, buys),
        "discipline": _score_discipline(sorted_trades, patterns),
        "diversification": _score_diversification(holdings),
        "performance": _score_performance(sells, buys, buying_power, initial_balance, holdings, currency),
    }

    scored = [d["score"] for d in scores.values() if d["score"] is not None]
    overall = round(sum(scored) / len(scored), 1) if scored else None
    graded = len(trades) >= MIN_TRADES_TO_GRADE and len(sells) >= MIN_SELLS_TO_GRADE
    return {
        "hasData": True,
        "scores": scores,
        "overall": overall,
        "grade": _grade(overall) if graded and overall is not None else None,
        "gradeNote": None if graded else (
            f"Early read: a grade needs {MIN_TRADES_TO_GRADE} trades including {MIN_SELLS_TO_GRADE} sells "
            f"(you have {_count(len(trades), 'trade')}, {_count(len(sells), 'sell')})."
        ),
    }


def _score_risk_management(trades, holdings, patterns, buying_power) -> dict:
    d = _Dimension(70)

    # Position sizing consistency
    if len(trades) >= 5:
        sizes = [trade_amount(t) for t in trades]
        avg = sum(sizes) / len(sizes)
        cv = (sum((s - avg) ** 2 for s in sizes) / len(sizes)) ** 0.5 / avg if avg > 0 else 0
        if cv < 0.3:
            d.add(15, "Consistent position sizing")
        elif cv > 0.8:
            d.add(-15, "Position sizes vary a lot from trade to trade")

    # Cash reserve
    total_invested = sum(holding_value(h) for h in holdings)
    net_worth = buying_power + total_invested
    cash_pct = (buying_power / net_worth * 100) if net_worth > 0 else 100
    if cash_pct > 15:
        d.add(10, f"Cash reserve of {cash_pct:.0f}%")
    elif cash_pct < 5:
        d.add(-10, f"Only {cash_pct:.0f}% in cash: little room to act on a dip or cut a loser without selling something else")

    if any(p["id"] == "concentration_risk" for p in patterns):
        d.add(-15, "Most of the money is in one stock")

    for p in patterns:
        if p["severity"] == "danger" and p["id"] != "concentration_risk":
            d.add(-10, f"Warning sign: {p['name']}")

    return d.result()


def _score_timing(sells, buys) -> dict:
    if not sells:
        return _Dimension.unscored("No sells yet: timing is judged on closed trades")
    d = _Dimension(50)

    winning = 0
    total_win_pct = 0
    total_loss_pct = 0
    judged = 0
    for sell in sells:
        avg_buy = _avg_buy(buys, sell["symbol"], sell["executed_at"])
        if avg_buy > 0:
            judged += 1
            pnl_pct = (float(sell["price"]) - avg_buy) / avg_buy * 100
            if pnl_pct > 0:
                winning += 1
                total_win_pct += pnl_pct
            else:
                total_loss_pct += abs(pnl_pct)
    if not judged:
        return _Dimension.unscored("No sells with a known buy price yet")

    win_rate = winning / judged * 100
    if win_rate >= 60:
        d.add(25, f"{win_rate:.0f}% of sells made money")
    elif win_rate >= 50:
        d.add(10, f"{win_rate:.0f}% of sells made money")
    elif win_rate < 40:
        d.add(-15, f"Only {win_rate:.0f}% of sells made money")
    else:
        d.note(f"{win_rate:.0f}% of sells made money")

    avg_win = total_win_pct / winning if winning > 0 else 0
    losing = judged - winning
    avg_loss = total_loss_pct / losing if losing > 0 else 0
    if avg_win > 0 and avg_loss > 0:
        ratio = avg_win / avg_loss
        if ratio > 2:
            d.add(15, f"Average win is {ratio:.1f}x the average loss")
        elif ratio > 1:
            d.add(5, f"Average win is {ratio:.1f}x the average loss")
        elif ratio < 0.5:
            d.add(-15, f"Average loss is {1 / ratio:.1f}x the average win")

    if judged < MIN_SELLS_TO_GRADE:
        d.note(f"Based on only {judged} sell{'s' if judged != 1 else ''}")
    return d.result()


def _score_discipline(sorted_trades, patterns) -> dict:
    d = _Dimension(65)

    bad_patterns = {"panic_selling", "revenge_trading", "overtrading", "fomo_buying", "winning_streak_overconfidence"}
    good_patterns = {"improving_trend", "diversification_good"}
    for p in patterns:
        if p["id"] in bad_patterns:
            d.add(-10, f"Detected: {p['name']}")
        elif p["id"] in good_patterns:
            d.add(10, p["name"])

    # Trading frequency regularity
    if len(sorted_trades) >= 5:
        gaps = []
        for i in range(1, len(sorted_trades)):
            gap = (sorted_trades[i]["executed_at"] - sorted_trades[i - 1]["executed_at"]).total_seconds() / 3600
            gaps.append(gap)
        avg_gap = sum(gaps) / len(gaps) if gaps else 0
        if avg_gap > 0:
            cv = (sum((g - avg_gap) ** 2 for g in gaps) / len(gaps)) ** 0.5 / avg_gap
            if cv < 0.5:
                d.add(10, "Steady trading rhythm")
            elif cv > 2:
                d.add(-5, "Trades come in bursts")

    return d.result()


def _score_diversification(holdings) -> dict:
    n = len(holdings)
    if n == 0:
        return _Dimension.unscored("No holdings right now")
    d = _Dimension(50)

    if n >= 8:
        d.add(25, f"{n} positions")
    elif n >= 5:
        d.add(15, f"{n} positions")
    elif n >= 3:
        d.add(5, f"{n} positions")
    else:
        d.add(-10, f"Only {n} position{'s' if n != 1 else ''}")

    total_val = sum(holding_value(h) for h in holdings)
    if total_val > 0:
        max_pct = max(holding_value(h) / total_val * 100 for h in holdings)
        if max_pct < 20:
            d.add(15, f"Largest position is {max_pct:.0f}% of holdings")
        elif max_pct > 50:
            d.add(-20, f"Largest position is {max_pct:.0f}% of holdings")
        elif max_pct > 30:
            d.add(-10, f"Largest position is {max_pct:.0f}% of holdings")

    return d.result()


def _score_performance(sells, buys, buying_power, initial_balance, holdings, currency: str = 'USD') -> dict:
    if initial_balance <= 0:
        return _Dimension.unscored("No starting balance to measure against")
    d = _Dimension(50)

    holdings_val = sum(holding_value(h) for h in holdings)
    net_worth = buying_power + holdings_val
    return_pct = (net_worth - initial_balance) / initial_balance * 100

    if return_pct > 20:
        d.add(30, f"{return_pct:.1f}% total return")
    elif return_pct > 10:
        d.add(20, f"{return_pct:.1f}% total return")
    elif return_pct > 0:
        d.add(10, f"{return_pct:.1f}% total return")
    elif return_pct > -5:
        d.add(-5, f"{return_pct:.1f}% total return")
    else:
        d.add(-20, f"{return_pct:.1f}% total return")

    realized = 0
    for sell in sells:
        avg = _avg_buy(buys, sell["symbol"], sell["executed_at"])
        if avg > 0:
            realized += (float(sell["price"]) - avg) * float(sell["shares"]) * trade_fx(sell)

    if realized > 0:
        d.add(10, f"Realized gains of {format_money(realized, currency)}")
    elif realized < -0.01 * initial_balance:
        d.add(-10, f"Realized losses of {format_money(-realized, currency)}")

    return d.result()


def _avg_buy(buys, symbol, before_dt) -> float:
    sym_buys = [b for b in buys if b["symbol"] == symbol and b["executed_at"] <= before_dt]
    if not sym_buys:
        return 0.0
    tc = sum(float(b["price"]) * float(b["shares"]) for b in sym_buys)
    ts = sum(float(b["shares"]) for b in sym_buys)
    return tc / ts if ts > 0 else 0.0


def _clamp(score: float) -> int:
    return max(0, min(100, int(score)))


def _grade(score: float) -> str:
    if score >= 90:
        return "A+"
    elif score >= 80:
        return "A"
    elif score >= 70:
        return "B"
    elif score >= 60:
        return "C"
    elif score >= 50:
        return "D"
    else:
        return "F"
