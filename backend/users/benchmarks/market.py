"""
Market data for benchmark scoring and agent trading, read from the stock service.

Scoring takes any object with `live_price(symbol)` and `daily_closes(symbol, since)`
(see `scoring.MarketData`), so tests can pass fixed prices instead of this class.
"""
from __future__ import annotations

import logging
from datetime import date
from typing import Optional
from zoneinfo import ZoneInfo

from django.utils import timezone

from stocks.services import get_stock_service

logger = logging.getLogger(__name__)

NEW_YORK = ZoneInfo('America/New_York')

# Shortest Yahoo Finance period that reaches back the given number of calendar days.
_PERIODS = ((5, '5d'), (28, '1mo'), (89, '3mo'), (180, '6mo'), (365, '1y'), (730, '2y'), (1825, '5y'))


def quote_price(result) -> Optional[float]:
    """The price in a `StockServiceResult`, or None when there is no usable quote."""
    quote = getattr(result, 'quote', None)
    if result is None or not result.success or quote is None:
        return None
    try:
        price = float(quote.price)
    except (TypeError, ValueError):
        return None
    return price if price > 0 else None


class StockServiceMarketData:
    """Live quotes and daily closes from the platform's stock service (Yahoo Finance)."""

    def __init__(self, service=None):
        self._service = service or get_stock_service()

    def live_price(self, symbol: str) -> Optional[float]:
        try:
            return quote_price(self._service.get_quote(symbol))
        except Exception:
            logger.exception('market: quote failed for %s', symbol)
            return None

    def daily_closes(self, symbol: str, since: date) -> dict[date, float]:
        """Daily closes keyed by New York trading date, from `since` to today."""
        days = (timezone.now().astimezone(NEW_YORK).date() - since).days + 1
        period = next((name for limit, name in _PERIODS if days <= limit), 'max')
        try:
            result = self._service.get_historical_data(symbol, period, '1d')
        except Exception:
            logger.exception('market: history failed for %s', symbol)
            return {}
        if not result.success or not result.bars:
            return {}
        closes: dict[date, float] = {}
        for bar in result.bars:
            try:
                day = date.fromisoformat(str(bar.time)[:10])
                close = float(bar.close)
            except (TypeError, ValueError):
                continue
            if day >= since and close > 0:
                closes[day] = close
        return closes
