"""
Order execution: one path for every fill on the platform.

The web app's market orders, limit-order fills (by the background worker or the
web app), the agent API and copy trading all move cash and shares through
`apply_fill`. Prices always come from the server's own quote: a client says
what it wants to trade, never at what price.

Cash comes from one of two places:
    - the account's buying power, for the person's or agent's own orders;
    - a copy relationship's allocation (`CopyRelationship.remaining_funds`),
      for trades copied from a leader. The allocation was set aside from buying
      power when copying started, so copied trades never touch buying power,
      and what is left goes back to buying power when copying stops.

Cash is held in the account's currency (UserSettings.currency); a stock is
priced in its own. When they differ, the cost or proceeds are converted at the
current exchange rate (see fx.py): a dollar account buying 6,678 rupees of an
Indian stock pays about 74 dollars, not 6,678. `Trade.total` stays in the
stock's currency and `Trade.settled_amount` records what the account paid or
received.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import datetime
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Optional

from django.db import transaction
from django.utils import timezone

from stocks.services import get_stock_service

from . import fx
from .fx import account_currency
from .market_hours import is_market_open
from .models import CopyRelationship, Holding, LimitOrder, Trade, UserProfile, UserSettings

logger = logging.getLogger(__name__)

CENT = Decimal('0.01')
PRICE_STEP = Decimal('0.000001')        # Trade.price and Holding.avg_cost keep 6 decimals
SHARE_STEP = Decimal('0.00000001')      # Trade.shares and Holding.shares keep 8 decimals
MAX_QUANTITY = Decimal('1000000000')
ZERO = Decimal('0')


class TradeRejected(Exception):
    """A fill that can't happen. `code` is machine-readable; `extra` carries the numbers."""

    def __init__(self, code: str, message: str, **extra):
        super().__init__(message)
        self.code = code
        self.message = message
        self.extra = extra


# ---------------------------------------------------------------------------
# Input parsing
# ---------------------------------------------------------------------------


def to_decimal(value) -> Optional[Decimal]:
    """A finite Decimal from user input, or None."""
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        return None
    return number if number.is_finite() else None


def parse_quantity(value) -> Optional[Decimal]:
    """A positive share quantity with at most 8 decimals, or None."""
    number = to_decimal(value)
    if number is None or number <= 0 or number > MAX_QUANTITY:
        return None
    if number != number.quantize(SHARE_STEP, rounding=ROUND_DOWN):
        return None
    return number.quantize(SHARE_STEP)


def parse_price(value) -> Optional[Decimal]:
    """A positive price with at most 6 decimals, or None."""
    number = to_decimal(value)
    if number is None or number <= 0 or number > MAX_QUANTITY:
        return None
    return number.quantize(PRICE_STEP, rounding=ROUND_HALF_UP)


def order_total(shares: Decimal, price: Decimal) -> Decimal:
    """What `shares` cost at `price`, rounded to the cent, in the stock's currency."""
    return (shares * price).quantize(CENT, rounding=ROUND_HALF_UP)


def settle(amount: Decimal, from_currency: str, to_currency: str, rounding) -> Decimal:
    """`amount` in the account's currency. Rejects the trade when no exchange rate, or no current one, is known."""
    try:
        converted = fx.convert(amount, from_currency, to_currency, rounding)
        fx.require_trusted(from_currency, to_currency)
        return converted
    except fx.FxUnavailable as missing:
        raise TradeRejected(
            'unsupported_currency',
            f'{missing.currency} can\'t be traded yet: no exchange rate is available for it.',
            currency=missing.currency,
        ) from None
    except fx.FxNotTrusted:
        raise TradeRejected(
            'fx_unavailable',
            f'Current exchange rates can\'t be fetched right now, so trades between '
            f'{fx.normalize(from_currency)} and {fx.normalize(to_currency)} are paused. '
            f'Trades in {fx.normalize(to_currency)} still work. Try again in a few minutes.',
            currency=fx.normalize(from_currency),
        ) from None


# ---------------------------------------------------------------------------
# Quotes
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Quote:
    symbol: str
    price: Decimal
    currency: str
    name: str
    asset_type: str = 'EQUITY'


def cannot_buy_reason(quote: Quote) -> Optional[str]:
    """Why this can't be bought, or None when it can. An index is a number to watch, not a thing to own."""
    if quote.asset_type == 'INDEX':
        return (f'{quote.symbol} is a market index, so it can\'t be bought. '
                'Buy a stock, or a fund that tracks the index.')
    return None


# Some exchanges quote in hundredths of the currency (London in pence). Prices are
# kept in the main unit, so 150 "GBp" becomes 1.50 GBP.
MINOR_UNIT_CURRENCIES = {'GBp': 'GBP', 'GBX': 'GBP', 'ZAc': 'ZAR', 'ILA': 'ILS'}


def _quote_from_result(symbol: str, result) -> Optional[Quote]:
    quote = getattr(result, 'quote', None) if result is not None else None
    if not getattr(result, 'success', False) or quote is None:
        return None
    price = parse_price(getattr(quote, 'price', None))
    if price is None:
        return None
    currency = str(getattr(quote, 'currency', None) or 'USD').strip()
    if currency in MINOR_UNIT_CURRENCIES:
        price = (price / 100).quantize(PRICE_STEP, rounding=ROUND_HALF_UP)
        currency = MINOR_UNIT_CURRENCIES[currency]
        if price <= 0:
            return None
    return Quote(
        symbol=symbol.upper(),
        price=price,
        currency=fx.normalize(currency),
        name=(getattr(quote, 'name', None) or symbol.upper())[:200],
        asset_type=str(getattr(quote, 'asset_type', None) or 'EQUITY').upper(),
    )


def live_quote(symbol: str) -> Optional[Quote]:
    """A fresh quote for pricing a fill. Skips the quote cache."""
    try:
        result = get_stock_service().get_quote(symbol, skip_cache=True)
    except Exception:
        logger.exception('trading: live quote failed for %s', symbol)
        return None
    return _quote_from_result(symbol, result)


def cached_quote(symbol: str) -> Optional[Quote]:
    """A quote that may be up to the cache's age (5 minutes). For checks, never for fills."""
    try:
        result = get_stock_service().get_quote(symbol)
    except Exception:
        logger.exception('trading: quote failed for %s', symbol)
        return None
    return _quote_from_result(symbol, result)


def cached_quotes(symbols) -> dict[str, Quote]:
    """Quotes for many symbols, from the cache where possible. Missing symbols are left out."""
    symbols = sorted({s.upper() for s in symbols if s})
    if not symbols:
        return {}
    try:
        results = get_stock_service().get_quotes(symbols)
    except Exception:
        logger.exception('trading: bulk quote failed for %s', symbols)
        return {}
    quotes = {}
    for symbol in symbols:
        quote = _quote_from_result(symbol, results.get(symbol))
        if quote is not None:
            quotes[symbol] = quote
    return quotes


# ---------------------------------------------------------------------------
# Fills
# ---------------------------------------------------------------------------


@dataclass
class Fill:
    trade: Trade
    user: UserProfile                       # locked and saved; buying_power is current
    holding: Optional[Holding]              # None once a sell closes the position
    pot: Optional[CopyRelationship] = None  # the copy allocation that paid, if any


def apply_fill(
    user_id,
    symbol: str,
    side: str,
    shares: Decimal,
    price: Decimal,
    *,
    currency: str,
    name: str,
    prepaid: Decimal = ZERO,
    pot_id=None,
    sell_up_to: bool = False,
) -> Fill:
    """Move cash and shares for one fill, under row locks, and record the Trade.

    price, currency  The stock's price and the currency it is quoted in. The
                cost or proceeds are converted to the account's currency.
    prepaid     Buying power already set aside for this fill (a limit order's
                reservation), in the account's currency. It's released, then
                the real cost is charged.
    pot_id      Pay from, and credit, this copy relationship's allocation
                instead of buying power.
    sell_up_to  Sell what's held when that's less than `shares` (copied sells).

    Raises TradeRejected when the fill can't happen; nothing is changed then.
    """
    side = side.upper()
    symbol = symbol.upper()
    if side not in ('BUY', 'SELL'):
        raise TradeRejected('invalid_side', 'side must be BUY or SELL.')
    price = price.quantize(PRICE_STEP, rounding=ROUND_HALF_UP)
    currency = fx.normalize(currency)

    with transaction.atomic():
        # Lock order: user, then copy relationship, then holding.
        user = UserProfile.objects.select_for_update().get(pk=user_id)
        cash_currency = account_currency(user)
        pot = None
        if pot_id is not None:
            pot = CopyRelationship.objects.select_for_update().get(pk=pot_id)
            if pot.status != CopyRelationship.ACTIVE:
                raise TradeRejected('copy_inactive', 'This copy relationship is no longer active.')

        if side == 'BUY':
            total = order_total(shares, price)
            settled = settle(total, currency, cash_currency, fx.CHARGE)     # what the account pays
            if total <= 0 or settled <= 0:
                raise TradeRejected('too_small', f'{shares.normalize():f} {symbol} is worth less than one cent.')
            if pot is not None:
                if settled > pot.remaining_funds:
                    raise TradeRejected(
                        'insufficient_allocated_funds', 'Not enough funds left in this copy allocation.',
                        cost=settled, available=pot.remaining_funds, currency=cash_currency,
                    )
                pot.remaining_funds -= settled
            else:
                available = user.buying_power + prepaid
                if settled > available:
                    raise TradeRejected(
                        'insufficient_buying_power', 'Insufficient buying power',
                        cost=settled, buying_power=user.buying_power, currency=cash_currency,
                    )
                user.buying_power = available - settled
            holding, _ = Holding.objects.select_for_update().get_or_create(
                user=user, symbol=symbol,
                defaults={'name': name, 'shares': ZERO, 'avg_cost': ZERO, 'currency': currency},
            )
            new_shares = holding.shares + shares
            holding.avg_cost = ((holding.shares * holding.avg_cost + total) / new_shares).quantize(PRICE_STEP)
            holding.shares = new_shares
            holding.name = holding.name or name
            holding.save()
        else:
            holding = Holding.objects.select_for_update().filter(user=user, symbol=symbol).first()
            if holding is None or holding.shares <= 0:
                raise TradeRejected('no_position', f'No holdings for {symbol}')
            if shares > holding.shares:
                if not sell_up_to:
                    raise TradeRejected(
                        'insufficient_shares', 'Insufficient shares',
                        held=holding.shares, requested=shares,
                    )
                shares = holding.shares
            total = order_total(shares, price)
            currency = fx.normalize(holding.currency or currency)
            settled = settle(total, currency, cash_currency, fx.CREDIT)     # what the account receives
            if pot is not None:
                pot.remaining_funds += settled
            else:
                user.buying_power += prepaid + settled
            name = holding.name or name
            holding.shares -= shares
            if holding.shares <= 0:
                holding.delete()
                holding = None
            else:
                holding.save()

        user.save(update_fields=['buying_power', 'updated_at'])
        if pot is not None:
            pot.save(update_fields=['remaining_funds'])
        trade = Trade.objects.create(
            user=user, symbol=symbol, name=name[:200], trade_type=side,
            shares=shares, price=price, total=total, currency=currency,
            settled_amount=settled, settled_currency=cash_currency,
        )
    return Fill(trade=trade, user=user, holding=holding, pot=pot)


def reward_fill(user: UserProfile, trade: Trade) -> list:
    """Achievements and XP for a person's fill. Returns the newly unlocked achievements."""
    from .achievement_service import check_achievements
    from .xp_service import award_achievement_xp, award_trade_xp

    new_achievements = check_achievements(user)
    avg_buy_price = None
    if trade.trade_type == 'SELL':
        buys = Trade.objects.filter(user=user, symbol=trade.symbol, trade_type='BUY')
        total_shares = sum(float(t.shares) for t in buys)
        if total_shares > 0:
            avg_buy_price = sum(float(t.price) * float(t.shares) for t in buys) / total_shares
    award_trade_xp(user, trade, avg_buy_price=avg_buy_price)
    award_achievement_xp(user, new_achievements)
    return new_achievements


def after_person_fill(user: UserProfile, trade: Trade) -> list:
    """What follows a person's own fill: copy it to followers, then award XP. Returns new achievements."""
    from .copy_trading_service import dispatch_copy_trades

    try:
        dispatch_copy_trades(trade)
    except Exception:
        logger.exception('trading: copying trade %s to followers failed', trade.id)
    return reward_fill(user, trade)


# ---------------------------------------------------------------------------
# Limit orders
# ---------------------------------------------------------------------------


def limit_reservation(order: LimitOrder) -> Decimal:
    """Buying power set aside while a BUY limit order is pending (none for SELL), in the account's currency."""
    if order.trade_type != 'BUY':
        return ZERO
    if order.reserved_amount is not None:
        return order.reserved_amount
    # Placed before conversion existed: the raw total was set aside.
    return order_total(order.shares, order.limit_price)


def place_limit_order(user: UserProfile, symbol: str, side: str, shares: Decimal,
                      limit_price: Decimal, *, name: str, currency: str) -> tuple[LimitOrder, Decimal]:
    """Create a pending limit order. A BUY sets its cost at the limit price aside from buying power.

    The amount set aside is the cost at the limit price in the account's
    currency, at today's exchange rate. When the order fills, it's released and
    the real cost (at the fill price and that moment's rate) is charged.
    Returns the order and the account's buying power afterwards.
    """
    currency = fx.normalize(currency)
    reserved = None
    with transaction.atomic():
        user = UserProfile.objects.select_for_update().get(pk=user.pk)
        if side == 'BUY':
            total = order_total(shares, limit_price)
            reserved = settle(total, currency, account_currency(user), fx.CHARGE)
            if total <= 0 or reserved <= 0:
                raise TradeRejected('too_small', 'This order is worth less than one cent.')
            if reserved > user.buying_power:
                raise TradeRejected('insufficient_buying_power', 'Insufficient buying power',
                                    cost=reserved, buying_power=user.buying_power,
                                    currency=account_currency(user))
            user.buying_power -= reserved
            user.save(update_fields=['buying_power', 'updated_at'])
        else:
            holding = Holding.objects.filter(user=user, symbol=symbol).first()
            if holding is None or holding.shares <= 0:
                raise TradeRejected('no_position', f'No holdings for {symbol}')
            if shares > holding.shares:
                raise TradeRejected('insufficient_shares', 'Insufficient shares',
                                    held=holding.shares, requested=shares)
        order = LimitOrder.objects.create(
            user=user, symbol=symbol, name=name[:200], trade_type=side,
            shares=shares, limit_price=limit_price, currency=currency, reserved_amount=reserved,
        )
    return order, user.buying_power


def close_limit_order(order_id, new_status: str, user_id=None) -> Optional[LimitOrder]:
    """Cancel or expire a pending order and release its reservation. None if it wasn't pending."""
    with transaction.atomic():
        orders = LimitOrder.objects.select_for_update().filter(pk=order_id, status='PENDING')
        if user_id is not None:
            orders = orders.filter(user_id=user_id)
        order = orders.first()
        if order is None:
            return None
        reserved = limit_reservation(order)
        if reserved:
            user = UserProfile.objects.select_for_update().get(pk=order.user_id)
            user.buying_power += reserved
            user.save(update_fields=['buying_power', 'updated_at'])
        order.status = new_status
        order.save(update_fields=['status'])
    return order


@dataclass
class LimitFillOutcome:
    """What happened when a pending limit order was checked."""
    status: str                     # filled, waiting, expired, cancelled, not_pending
    reason: str = ''
    order: Optional[LimitOrder] = None
    fill: Optional[Fill] = None
    price: Optional[Decimal] = None
    new_achievements: list = field(default_factory=list)


def _price_meets_limit(order: LimitOrder, price: Decimal) -> bool:
    if order.trade_type == 'BUY':
        return price <= order.limit_price
    return price >= order.limit_price


def try_fill_limit_order(order_id, *, now: Optional[datetime] = None,
                         check_quote: Optional[Quote] = None) -> LimitFillOutcome:
    """Fill a pending limit order if the live price has reached its limit.

    `check_quote` is a recent (cached) price for a quick first look: when it
    doesn't meet the limit, no fresh quote is fetched. A fill always uses a
    fresh quote, and happens only while the symbol's market is open.
    """
    now = now or timezone.now()
    order = LimitOrder.objects.filter(pk=order_id).first()
    if order is None or order.status != 'PENDING':
        return LimitFillOutcome('not_pending', 'Order not found or not pending', order=order)
    if order.expires_at and order.expires_at <= now:
        closed = close_limit_order(order.pk, 'EXPIRED')
        return LimitFillOutcome('expired', 'The order expired', order=closed or order)

    market = is_market_open('US', order.symbol)
    if not market['is_open']:
        return LimitFillOutcome('waiting', market['reason'], order=order)
    if check_quote is not None and not _price_meets_limit(order, check_quote.price):
        return LimitFillOutcome('waiting', 'The price has not reached the limit', order=order,
                                price=check_quote.price)
    quote = live_quote(order.symbol)
    if quote is None:
        return LimitFillOutcome('waiting', f'No live price for {order.symbol} right now', order=order)
    if not _price_meets_limit(order, quote.price):
        return LimitFillOutcome('waiting', 'The price has not reached the limit', order=order,
                                price=quote.price)

    with transaction.atomic():
        order = LimitOrder.objects.select_for_update().get(pk=order.pk)
        if order.status != 'PENDING':
            return LimitFillOutcome('not_pending', 'Order not found or not pending', order=order)
        try:
            fill = apply_fill(
                order.user_id, order.symbol, order.trade_type, order.shares, quote.price,
                currency=order.currency, name=order.name or quote.name,
                prepaid=limit_reservation(order),
            )
        except TradeRejected as rejected:
            if rejected.code == 'fx_unavailable':
                # Exchange rates are down for now: keep the order and try again later.
                return LimitFillOutcome('waiting', rejected.message, order=order, price=quote.price)
            # A SELL whose shares were sold some other way, or a BUY that the exchange rate
            # has since made cost more than the account can pay. Cancel it and give back
            # what was set aside.
            reserved = limit_reservation(order)
            if reserved:
                user = UserProfile.objects.select_for_update().get(pk=order.user_id)
                user.buying_power += reserved
                user.save(update_fields=['buying_power', 'updated_at'])
            order.status = 'CANCELLED'
            order.save(update_fields=['status'])
            return LimitFillOutcome('cancelled', rejected.message, order=order, price=quote.price)
        order.status = 'FILLED'
        order.filled_at = now
        order.save(update_fields=['status', 'filled_at'])

    new_achievements = after_person_fill(fill.user, fill.trade)
    logger.info('trading: filled limit order %s %s %s %s @ %s',
                order.pk, order.trade_type, order.shares, order.symbol, quote.price)
    return LimitFillOutcome('filled', order=order, fill=fill, price=quote.price,
                            new_achievements=new_achievements)


# ---------------------------------------------------------------------------
# Account currency
# ---------------------------------------------------------------------------


def change_account_currency(user_id, new_currency: str) -> UserProfile:
    """Switch the currency an account's cash is held in, converting the cash at the current rate.

    Buying power, the starting balance, pending BUY reservations and
    copy-trading allocations are all converted, so the account is worth the
    same before and after. Holdings and trades stay in their stocks' own
    currencies. Raises ValueError for a currency with no exchange rate.
    """
    new_currency = fx.normalize(new_currency)
    if not fx.is_supported(new_currency):
        raise ValueError(f'{new_currency} is not a supported currency.')

    with transaction.atomic():
        # Lock order: limit orders, then the user, then copy relationships (as fills do).
        list(LimitOrder.objects.select_for_update().filter(user_id=user_id, status='PENDING', trade_type='BUY'))
        user = UserProfile.objects.select_for_update().get(pk=user_id)
        settings, _ = UserSettings.objects.get_or_create(user=user)
        old_currency = fx.normalize(settings.currency)
        if old_currency == new_currency:
            return user
        try:
            factor = fx.rate(old_currency, new_currency)
            fx.require_trusted(old_currency, new_currency)
        except fx.FxUnavailable as missing:
            raise ValueError(f'No exchange rate is available for {missing.currency}.') from None
        except fx.FxNotTrusted:
            raise ValueError('Current exchange rates can\'t be fetched right now, so your cash can\'t be '
                             'converted. Try again in a few minutes.') from None

        def converted(amount: Decimal) -> Decimal:
            return fx.convert(amount, old_currency, new_currency)

        user.buying_power = converted(user.buying_power)
        user.initial_balance = converted(user.initial_balance)
        user.save(update_fields=['buying_power', 'initial_balance', 'updated_at'])
        # Orders placed since the first lock can't fill until this commits: a fill needs the user row.
        for order in LimitOrder.objects.select_for_update().filter(user=user, status='PENDING', trade_type='BUY'):
            order.reserved_amount = converted(limit_reservation(order))
            order.save(update_fields=['reserved_amount'])
        for pot in CopyRelationship.objects.select_for_update().filter(copier=user):
            pot.allocated_funds = converted(pot.allocated_funds)
            pot.remaining_funds = converted(pot.remaining_funds)
            pot.save(update_fields=['allocated_funds', 'remaining_funds'])
        settings.currency = new_currency
        settings.save(update_fields=['currency'])
        user.settings = settings
    logger.info('trading: account %s switched from %s to %s at %s', user_id, old_currency, new_currency, factor)
    return user
