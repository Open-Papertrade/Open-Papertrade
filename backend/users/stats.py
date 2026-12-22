"""
Trader statistics for the leaderboard, profiles, friends lists and reports.

    portfolioReturn  Return on what the account was given, with holdings at
                     market prices (see valuation.py), so unrealized gains count.
    realizedProfit   Profit on sells, in US dollars so accounts in different
                     currencies compare. Each sell is measured against the
                     average price of every buy of that symbol up to the
                     sell's time, and its profit is converted from the stock's
                     currency.
    totalTrades      Number of trades.
    winRate          Share of sells above that average buy price, in percent.

`leaderboard_stats` computes them for many accounts at once: a few queries in
total, rather than several per account and per sell.
"""
from __future__ import annotations

import logging
from collections import defaultdict
from itertools import groupby

from . import fx
from .models import Trade
from .valuation import Valuation, value_accounts

logger = logging.getLogger(__name__)

PROFIT_CURRENCY = 'USD'     # the currency realizedProfit is reported in


def _to_profit_currency(currency: str, rates: dict):
    """The rate from `currency` to US dollars, or None when no rate is known (the profit is then left out)."""
    currency = fx.normalize(currency)
    if currency not in rates:
        try:
            rates[currency] = float(fx.rate(currency, PROFIT_CURRENCY))
        except fx.FxUnavailable:
            logger.warning('stats: no exchange rate for %s; its profits are left out', currency)
            rates[currency] = None
    return rates[currency]


def trade_stats(trades) -> dict:
    """Realized profit (in US dollars), trade count and win rate from one account's trades."""
    trades = sorted(trades, key=lambda t: t.executed_at)
    rates: dict[str, float] = {}
    buy_cost = defaultdict(float)       # symbol -> sum(price * shares) of buys so far
    buy_shares = defaultdict(float)     # symbol -> sum(shares) of buys so far
    realized_profit = 0.0
    total_sells = winning_sells = 0

    # Trades at the same moment: buys count toward sells at that moment ("up to the sell's time").
    for _, same_moment in groupby(trades, key=lambda t: t.executed_at):
        same_moment = list(same_moment)
        for t in same_moment:
            if t.trade_type == 'BUY':
                buy_cost[t.symbol] += float(t.price) * float(t.shares)
                buy_shares[t.symbol] += float(t.shares)
        for t in same_moment:
            if t.trade_type != 'SELL':
                continue
            total_sells += 1
            if buy_shares[t.symbol] > 0:
                avg_buy_price = buy_cost[t.symbol] / buy_shares[t.symbol]
                profit = (float(t.price) - avg_buy_price) * float(t.shares)     # in the stock's currency
                rate = _to_profit_currency(getattr(t, 'currency', None), rates)
                if rate is not None:
                    realized_profit += profit * rate
                if float(t.price) > avg_buy_price:
                    winning_sells += 1

    return {
        'realizedProfit': round(realized_profit, 2),
        'realizedProfitCurrency': PROFIT_CURRENCY,
        'totalTrades': len(trades),
        'closedTrades': total_sells,
        # None until there is a sell to judge: 0% would claim every sell lost money.
        'winRate': round(winning_sells / total_sells * 100, 1) if total_sells else None,
    }


def _stats(valuation: Valuation, trades) -> dict:
    return {
        'portfolioReturn': round(valuation.return_pct, 2),
        **trade_stats(trades),
    }


def compute_trader_stats(user, valuation: Valuation | None = None) -> dict:
    """Stats for one account."""
    valuation = valuation or value_accounts([user])[user.pk]
    return _stats(valuation, Trade.objects.filter(user=user))


def leaderboard_stats(users) -> dict:
    """{user_id: stats} for many accounts, with one quote call and a few queries."""
    users = list(users)
    if not users:
        return {}
    valuations = value_accounts(users)
    trades = defaultdict(list)
    for trade in Trade.objects.filter(user_id__in=[u.pk for u in users]).order_by('executed_at'):
        trades[trade.user_id].append(trade)
    return {u.pk: _stats(valuations[u.pk], trades[u.pk]) for u in users}
