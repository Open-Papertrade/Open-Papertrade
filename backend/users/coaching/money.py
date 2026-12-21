"""
Money amounts for the coaching maths, in the account's own currency.

An account can hold stocks priced in different currencies (US stocks in
dollars, Indian ones in rupees). Anything summed or compared across symbols
must be in one currency first, or 6,678 rupees counts the same as 6,678
dollars. coaching_views adds two fields for that:

    holding["value"]  the position's market value in the account's currency
    trade["fx"]       what one unit of the trade's currency is worth in the
                      account's currency

Comparisons within one symbol (a sell price against its buy price) need no
conversion.
"""
from __future__ import annotations


def holding_value(holding: dict) -> float:
    """The position's value in the account's currency (its cost when no value was supplied)."""
    value = holding.get("value")
    if value is None:
        return float(holding["shares"]) * float(holding["avg_cost"])
    return float(value)


def trade_fx(trade: dict) -> float:
    return float(trade.get("fx") or 1.0)


def trade_amount(trade: dict) -> float:
    """The trade's total in the account's currency."""
    return float(trade["total"]) * trade_fx(trade)


CURRENCY_SYMBOLS = {
    'USD': '$', 'EUR': '€', 'GBP': '£', 'INR': '₹', 'JPY': '¥',
    'CAD': 'C$', 'AUD': 'A$', 'CHF': 'CHF ', 'CNY': '¥', 'SGD': 'S$',
}


def format_money(amount: float, currency: str = 'USD') -> str:
    """A whole-number amount with the currency's symbol, e.g. "₹6,678"."""
    symbol = CURRENCY_SYMBOLS.get((currency or 'USD').upper(), f'{currency} ')
    return f'{"-" if amount < 0 else ""}{symbol}{abs(amount):,.0f}'
