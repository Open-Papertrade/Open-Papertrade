"""
Portfolio valuation at market prices, in each account's own currency.

Buying power is held in the account's currency (UserSettings.currency). Each
holding is priced in its own currency and converted, as the dashboard does.
Money set aside (pending BUY limit orders, copy-trading allocations) still
belongs to the account, so it counts toward the account's value.

`contributed` is what the account was given: its starting balance plus
transfers received minus transfers sent (since the account was last reset).
Returns are measured against it, so a transfer from a friend isn't a gain.
"""
from __future__ import annotations

import logging
from collections import defaultdict
from dataclasses import dataclass, field
from decimal import Decimal

from django.db.models import Q, Sum

from . import fx
from .fx import account_currency  # noqa: F401  (imported from here by other modules)
from .models import CopyRelationship, Holding, LimitOrder, Transfer
from .trading import CENT, ZERO, Quote, cached_quotes, limit_reservation

logger = logging.getLogger(__name__)


@dataclass
class Valuation:
    currency: str
    cash: Decimal = ZERO                # buying power
    reserved: Decimal = ZERO            # set aside for pending BUY limit orders
    allocated: Decimal = ZERO           # set aside for copy trading (active or paused)
    holdings_value: Decimal = ZERO      # at market prices, converted to `currency`
    cost_basis: Decimal = ZERO          # what the holdings cost, converted to `currency`
    contributed: Decimal = ZERO         # starting balance + transfers received - transfers sent
    prices_missing: list[str] = field(default_factory=list)   # valued at cost: no price available
    positions: dict[str, Decimal] = field(default_factory=dict)  # symbol -> market value in `currency`

    @property
    def total(self) -> Decimal:
        return self.cash + self.reserved + self.allocated + self.holdings_value

    @property
    def pnl(self) -> Decimal:
        return self.total - self.contributed

    @property
    def return_pct(self) -> float:
        if self.contributed <= 0:
            return 0.0
        return float(self.pnl / self.contributed * 100)


def _convert(amount: Decimal, from_currency: str, to_currency: str) -> Decimal:
    """`amount` in `to_currency`, unrounded. Left unconverted (and logged) when no rate is known."""
    if not amount or fx.normalize(from_currency) == fx.normalize(to_currency):
        return amount
    try:
        return amount * fx.rate(from_currency, to_currency)
    except fx.FxUnavailable:
        logger.error('valuation: no exchange rate to convert %s %s to %s; using it unconverted',
                     amount, from_currency, to_currency)
        return amount


def fx_rate(from_currency: str, to_currency: str) -> float:
    """How many units of `to_currency` one unit of `from_currency` is worth (1 when no rate is known)."""
    return float(_convert(Decimal('1'), from_currency, to_currency))


def _net_transfers(users) -> dict:
    """{user_id: transfers received minus sent, in the account's currency}.

    Each transfer is counted in the currency it was made in on that side, and
    converted only when the account has changed currency since. Transfers from
    before an account's last reset don't count: a reset starts it over.
    """
    by_id = {u.pk: u for u in users}
    net = defaultdict(lambda: ZERO)
    transfers = Transfer.objects.filter(Q(to_user_id__in=by_id) | Q(from_user_id__in=by_id)).values_list(
        'from_user_id', 'to_user_id', 'display_amount', 'currency',
        'recipient_display_amount', 'recipient_currency', 'created_at',
    )
    for sender_id, recipient_id, sent, sent_currency, received, received_currency, created_at in transfers:
        for user_id, amount, currency in ((recipient_id, received, received_currency), (sender_id, -sent, sent_currency)):
            user = by_id.get(user_id)
            if user is None or (user.last_reset_at and created_at <= user.last_reset_at):
                continue
            net[user_id] += _convert(amount, currency, account_currency(user))
    return net


def _sums(queryset, key: str, value: str) -> dict:
    return {row[key]: row['total'] or ZERO for row in queryset.values(key).annotate(total=Sum(value))}


def value_accounts(users, quotes: dict[str, Quote] | None = None) -> dict:
    """Value many accounts with a handful of queries and one bulk quote call.

    Returns {user_id: Valuation}. Pass `quotes` to price with quotes you
    already have; otherwise they're fetched (from the quote cache where possible).
    """
    users = list(users)
    ids = [u.pk for u in users]
    if not ids:
        return {}

    holdings = defaultdict(list)
    for holding in Holding.objects.filter(user_id__in=ids, shares__gt=0):
        holdings[holding.user_id].append(holding)
    if quotes is None:
        quotes = cached_quotes({h.symbol for hs in holdings.values() for h in hs})

    reserved = defaultdict(lambda: ZERO)
    for order in LimitOrder.objects.filter(user_id__in=ids, status='PENDING', trade_type='BUY'):
        reserved[order.user_id] += limit_reservation(order)
    allocated = _sums(
        CopyRelationship.objects.filter(
            copier_id__in=ids, status__in=[CopyRelationship.ACTIVE, CopyRelationship.PAUSED]),
        'copier_id', 'remaining_funds',
    )
    transfers = _net_transfers(users)

    valuations = {}
    for user in users:
        currency = account_currency(user)
        valuation = Valuation(
            currency=currency,
            cash=user.buying_power,
            reserved=reserved[user.pk],
            allocated=allocated.get(user.pk, ZERO),
            contributed=(user.initial_balance + transfers[user.pk]).quantize(CENT),
        )
        for holding in holdings[user.pk]:
            holding_currency = (holding.currency or 'USD').upper()
            cost = holding.shares * holding.avg_cost
            quote = quotes.get(holding.symbol.upper())
            if quote is None:
                valuation.prices_missing.append(holding.symbol)
                value = cost
            else:
                value = holding.shares * quote.price
                holding_currency = quote.currency or holding_currency
            converted = _convert(value, holding_currency, currency)
            valuation.positions[holding.symbol] = converted.quantize(CENT)
            valuation.holdings_value += converted
            valuation.cost_basis += _convert(cost, (holding.currency or 'USD').upper(), currency)
        valuation.holdings_value = valuation.holdings_value.quantize(CENT)
        valuation.cost_basis = valuation.cost_basis.quantize(CENT)
        valuations[user.pk] = valuation
    return valuations


def value_account(user, quotes: dict[str, Quote] | None = None) -> Valuation:
    return value_accounts([user], quotes)[user.pk]
