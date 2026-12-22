"""
Currency conversion for money that moves between currencies.

An account's cash (buying power, its starting balance, copy-trading
allocations, limit-order reservations) is held in one currency: the account's
currency, UserSettings.currency. Stocks are priced in their own currency. So a
dollar account buying an Indian stock pays the rupee cost converted to dollars,
at the rate from stocks.services.CurrencyExchangeService.

Conversion here is strict: a currency with no known rate raises FxUnavailable
instead of being treated as worth one unit of the other currency. Money only
moves at rates from a real source: when every source is down and only the
built-in fallback table is left, require_trusted() raises FxNotTrusted.
"""
from __future__ import annotations

import logging
from decimal import ROUND_DOWN, ROUND_HALF_UP, ROUND_UP, Decimal

logger = logging.getLogger(__name__)

CENT = Decimal('0.01')
DEFAULT_CURRENCY = 'USD'

# Rounding for a converted amount: in the platform's favour when cash moves, so
# rounding can never be farmed with many tiny orders.
CHARGE = ROUND_UP       # what an account pays
CREDIT = ROUND_DOWN     # what an account receives
NEAREST = ROUND_HALF_UP


class FxUnavailable(Exception):
    """No exchange rate is known for a currency."""

    def __init__(self, currency: str):
        super().__init__(f'No exchange rate is available for {currency}.')
        self.currency = currency


class FxNotTrusted(Exception):
    """The only rate known for a currency is the built-in fallback table's, which isn't current."""

    def __init__(self, currency: str):
        super().__init__(f'No current exchange rate is available for {currency}.')
        self.currency = currency


def normalize(currency) -> str:
    return (str(currency or '').strip() or DEFAULT_CURRENCY).upper()


def account_currency(user) -> str:
    """The currency the account's cash is held in."""
    try:
        return normalize(user.settings.currency)
    except Exception:       # no UserSettings row yet
        return DEFAULT_CURRENCY


def _rates() -> dict:
    from stocks.services import CurrencyExchangeService
    from stocks.services.currency_service import HARDCODED_FALLBACK_RATES

    try:
        live = CurrencyExchangeService.get_rates() or {}
    except Exception:
        logger.exception('fx: exchange-rate service failed; using the built-in table')
        live = {}
    # A live source may cover fewer currencies than the built-in table.
    return {**HARDCODED_FALLBACK_RATES, **live, 'USD': 1.0}


def rate_info() -> dict:
    """Where the rates in use came from: {'source', 'label', 'asOf', 'trusted'}."""
    from stocks.services import CurrencyExchangeService

    try:
        return CurrencyExchangeService.get_rate_info()
    except Exception:
        logger.exception('fx: could not read the exchange-rate source')
        return {'source': 'hardcoded', 'label': 'Built-in fallback table (not current)',
                'asOf': None, 'trusted': False}


def require_trusted(from_currency, to_currency) -> None:
    """Raise FxNotTrusted unless both currencies have a rate from a real source. Same currency is always fine."""
    from stocks.services import CurrencyExchangeService

    source, target = normalize(from_currency), normalize(to_currency)
    if source == target:
        return
    if not rate_info()['trusted']:
        raise FxNotTrusted(target if source == 'USD' else source)
    live = CurrencyExchangeService.get_rates() or {}
    for currency in (source, target):
        if currency != 'USD' and currency not in live:
            raise FxNotTrusted(currency)


def supported_currencies() -> list[str]:
    return sorted(_rates())


def is_supported(currency) -> bool:
    return normalize(currency) in _rates()


def _per_usd(currency: str, rates: dict) -> Decimal:
    """Units of `currency` one US dollar buys."""
    try:
        value = Decimal(str(rates[currency]))
    except (KeyError, ArithmeticError, ValueError):
        raise FxUnavailable(currency) from None
    if not value.is_finite() or value <= 0:
        raise FxUnavailable(currency)
    return value


def rate(from_currency, to_currency) -> Decimal:
    """How many units of `to_currency` one unit of `from_currency` is worth."""
    source, target = normalize(from_currency), normalize(to_currency)
    if source == target:
        return Decimal('1')
    rates = _rates()
    return _per_usd(target, rates) / _per_usd(source, rates)


def convert(amount: Decimal, from_currency, to_currency, rounding=NEAREST) -> Decimal:
    """`amount` converted and rounded to the cent. Unchanged when the currencies match."""
    amount = Decimal(amount)
    source, target = normalize(from_currency), normalize(to_currency)
    if source == target:
        return amount
    rates = _rates()
    # Multiply before dividing. Multiplying by a ready-made rate (1/86) leaves 6,450
    # rupees a hair above 75 dollars, and rounding up would then charge 75.01.
    exact = amount * _per_usd(target, rates) / _per_usd(source, rates)
    return exact.quantize(CENT, rounding=rounding)
