"""
Stock Service — Yahoo Finance for all price data.

Finnhub is only used for real-time market status (holiday detection).
"""

import hashlib
import logging
from typing import Optional
from dataclasses import dataclass

from django.conf import settings
from django.core.cache import cache

from .base_provider import StockQuote, ProviderError, HistoricalBar
from .finnhub_provider import FinnhubProvider
from .yahoo_provider import YahooFinanceProvider

logger = logging.getLogger(__name__)


@dataclass
class StockServiceResult:
    """Result from stock service including metadata."""
    quote: Optional[StockQuote]
    success: bool
    primary_used: bool
    errors: list[ProviderError]
    cached: bool = False

    def to_dict(self) -> dict:
        return {
            "data": self.quote.to_dict() if self.quote else None,
            "success": self.success,
            "primaryUsed": self.primary_used,
            "errors": [e.to_dict() for e in self.errors],
            "cached": self.cached,
        }


@dataclass
class HistoricalDataResult:
    """Result from historical data request."""
    bars: Optional[list[HistoricalBar]]
    success: bool
    symbol: str
    period: str
    interval: str
    cached: bool = False

    def to_dict(self) -> dict:
        return {
            "bars": [b.to_dict() for b in self.bars] if self.bars else [],
            "success": self.success,
            "symbol": self.symbol,
            "period": self.period,
            "interval": self.interval,
            "count": len(self.bars) if self.bars else 0,
            "cached": self.cached,
        }


class StockService:
    """
    Stock service using Yahoo Finance for all price/quote/search data.

    Finnhub is retained solely for real-time market-status checks
    (holiday detection via /stock/market-status).

    Features:
    - Caching in Django's cache, shared by every server process and the worker
    - Error tracking for debugging
    """

    # Seconds each kind of answer is kept. Quotes follow STOCK_CACHE_TTL; fills never use the cache.
    HISTORY_TTL = 300
    FIRST_TRADE_TTL = 12 * 3600
    MARKET_STATUS_TTL = 300
    NEWS_TTL = 1800

    # Finnhub exchange codes (used only for market status)
    EXCHANGE_CODES = {
        'US': 'US',
        'IN': 'NSE',
    }

    def __init__(self):
        self.provider = YahooFinanceProvider()
        self._finnhub = FinnhubProvider()  # only for market status

    GENERATION_KEY = 'stocks:generation'

    def _key(self, kind: str, *parts: str, generation: Optional[int] = None) -> str:
        # The generation is part of every key, so clear_cache() can drop all market data
        # at once without touching anything else in the shared cache. Hashed so any
        # symbol makes a safe key for every cache backend.
        if generation is None:
            generation = self._generation()
        return f'stocks:{generation}:{kind}:' + hashlib.sha256(':'.join(parts).encode()).hexdigest()[:40]

    def _generation(self) -> int:
        return cache.get(self.GENERATION_KEY) or 0

    @property
    def quote_ttl(self) -> int:
        return int(getattr(settings, 'STOCK_CACHE_TTL', 60))

    def _get_from_cache(self, symbol: str) -> Optional[StockQuote]:
        """The cached quote, if one is still fresh."""
        return cache.get(self._key('quote', symbol))

    def _set_cache(self, symbol: str, quote: StockQuote):
        """Cache a quote. Its timestamp says when it was fetched, so its age can be shown."""
        cache.set(self._key('quote', symbol), quote, self.quote_ttl)

    def get_quote(self, symbol: str, skip_cache: bool = False) -> StockServiceResult:
        """
        Get a stock quote from Yahoo Finance.

        Args:
            symbol: Stock ticker symbol
            skip_cache: If True, bypass cache and fetch fresh data

        Returns:
            StockServiceResult with quote and metadata
        """
        symbol = symbol.upper()

        # Check cache first
        if not skip_cache:
            cached_quote = self._get_from_cache(symbol)
            if cached_quote:
                logger.debug(f"Cache hit for {symbol}")
                return StockServiceResult(
                    quote=cached_quote,
                    success=True,
                    primary_used=False,
                    errors=[],
                    cached=True,
                )

        quote = self.provider.get_quote(symbol)
        if quote:
            self._set_cache(symbol, quote)
            return StockServiceResult(
                quote=quote,
                success=True,
                primary_used=False,
                errors=[],
            )

        return StockServiceResult(
            quote=None,
            success=False,
            primary_used=False,
            errors=[ProviderError(
                provider=self.provider.name,
                error_type="no_data",
                message=f"No data returned for {symbol}",
            )],
        )

    def get_quotes(self, symbols: list[str], skip_cache: bool = False) -> dict[str, StockServiceResult]:
        """
        Get quotes for multiple symbols.

        Args:
            symbols: List of stock ticker symbols
            skip_cache: If True, bypass cache and fetch fresh data

        Returns:
            Dictionary mapping symbols to their results
        """
        results = {}
        symbols_to_fetch = []

        # Check cache first: one read for all of them.
        if not skip_cache:
            generation = self._generation()
            keys = {s.upper(): self._key('quote', s.upper(), generation=generation) for s in symbols}
            found = cache.get_many(list(keys.values()))
            for symbol in symbols:
                symbol = symbol.upper()
                cached_quote = found.get(keys[symbol])
                if cached_quote:
                    results[symbol] = StockServiceResult(
                        quote=cached_quote,
                        success=True,
                        primary_used=False,
                        errors=[],
                        cached=True,
                    )
                else:
                    symbols_to_fetch.append(symbol)
        else:
            symbols_to_fetch = [s.upper() for s in symbols]

        if not symbols_to_fetch:
            return results

        fetched = self.provider.get_quotes(symbols_to_fetch)
        for symbol, quote in fetched.items():
            if quote:
                self._set_cache(symbol, quote)
                results[symbol] = StockServiceResult(
                    quote=quote,
                    success=True,
                    primary_used=False,
                    errors=[],
                )
            else:
                results[symbol] = StockServiceResult(
                    quote=None,
                    success=False,
                    primary_used=False,
                    errors=[ProviderError(
                        provider=self.provider.name,
                        error_type="no_data",
                        message=f"No data returned for {symbol}",
                    )],
                )

        return results

    def search(self, query: str) -> list[dict]:
        """
        Search for stock symbols by name or symbol.

        Args:
            query: Search query (company name or partial symbol)
                   e.g., "Apple", "AAPL", "Reliance", "TCS"

        Returns:
            List of matching symbols with name, exchange, and type info
        """
        all_results = []
        seen_symbols = set()

        yahoo_results = self.provider.search_symbol(query)
        for i, result in enumerate(yahoo_results):
            symbol = result.get('symbol', '').upper()
            if symbol and symbol not in seen_symbols:
                seen_symbols.add(symbol)
                result['_order'] = i
                all_results.append(result)

        # Sort results with smart prioritization
        query_upper = query.upper()
        def sort_key(r):
            symbol = r.get('symbol', '').upper()
            name = r.get('name', '').upper()
            asset_type = r.get('type', '').upper()
            original_order = r.get('_order', 999)

            is_equity = asset_type in ('EQUITY', 'COMMON STOCK')
            is_etf = asset_type == 'ETF'
            is_crypto = asset_type == 'CRYPTOCURRENCY'

            # Priority 0: Exact symbol match (EQUITY)
            if symbol == query_upper and is_equity:
                return (0, 0, original_order)

            # Priority 1: Exact symbol match (other)
            if symbol == query_upper:
                return (1, 0, original_order)

            # Priority 2: EQUITY where name contains query (relevance order)
            if is_equity and query_upper in name:
                return (2, 0, original_order)

            # Priority 3: EQUITY where symbol starts with query
            if is_equity and symbol.startswith(query_upper):
                return (3, 0, original_order)

            # Priority 4: Other EQUITY (preserve relevance)
            if is_equity:
                return (4, 0, original_order)

            # Priority 5: ETF
            if is_etf:
                return (5, 0, original_order)

            # Priority 6: Crypto where symbol/name matches
            if is_crypto and (symbol.startswith(query_upper) or query_upper in name):
                return (6, 0, original_order)

            # Priority 7: Everything else
            return (7, 0, original_order)

        all_results.sort(key=sort_key)

        # Remove internal fields and limit results
        for r in all_results:
            r.pop('_order', None)

        return all_results[:15]

    def get_company_profile(self, symbol: str) -> Optional[dict]:
        """
        Get company profile information.

        Args:
            symbol: Stock ticker symbol

        Returns:
            Company profile dict or None
        """
        return self.provider.get_company_profile(symbol)

    def get_provider_status(self) -> dict:
        """Get status of stock data providers."""
        return {
            "provider": {
                "name": self.provider.name,
                "available": self.provider.is_available(),
            },
            "finnhubMarketStatus": {
                "name": self._finnhub.name,
                "available": self._finnhub.is_available(),
            },
            "cacheSeconds": self.quote_ttl,
        }

    def get_market_status(self, exchange: str) -> Optional[dict]:
        """
        Get market status from Finnhub with caching.

        Args:
            exchange: Market code ('US' or 'IN')

        Returns:
            Dict with isOpen, holiday, session, etc., or None if unavailable.
        """
        finnhub_exchange = self.EXCHANGE_CODES.get(exchange, exchange)

        key = self._key('market-status', finnhub_exchange)
        cached_data = cache.get(key)
        if cached_data is not None:
            return cached_data

        # Fetch from Finnhub
        if not self._finnhub.is_available():
            return None

        data = self._finnhub.get_market_status(finnhub_exchange)
        if data:
            cache.set(key, data, self.MARKET_STATUS_TTL)
        return data

    def clear_cache(self):
        """Forget all cached market data; the old entries expire on their own. Nothing else is touched."""
        cache.set(self.GENERATION_KEY, self._generation() + 1, None)

    def get_news(self, symbol: str) -> Optional[list[dict]]:
        """
        Get recent news for a symbol with caching.

        Args:
            symbol: Stock ticker symbol

        Returns:
            List of news article dicts, or None on failure
        """
        symbol = symbol.upper()
        key = self._key('news', symbol)
        articles = cache.get(key)
        if articles is not None:
            return articles

        articles = self.provider.get_news(symbol)
        if articles is not None:
            cache.set(key, articles, self.NEWS_TTL)
        return articles

    def get_historical_data(self, symbol: str, period: str, interval: str) -> HistoricalDataResult:
        """
        Get historical OHLC data from Yahoo Finance.

        Args:
            symbol: Stock ticker symbol
            period: yfinance period string
            interval: yfinance interval string

        Returns:
            HistoricalDataResult with bars and metadata
        """
        symbol = symbol.upper()
        key = self._key('history', symbol, period, interval)
        bars = cache.get(key)
        if bars:
            return HistoricalDataResult(
                bars=bars, success=True, symbol=symbol,
                period=period, interval=interval, cached=True,
            )

        bars = self.provider.get_historical_data(symbol, period, interval)
        if bars:
            cache.set(key, bars, self.HISTORY_TTL)
            return HistoricalDataResult(
                bars=bars, success=True, symbol=symbol,
                period=period, interval=interval,
            )

        return HistoricalDataResult(
            bars=None, success=False, symbol=symbol,
            period=period, interval=interval,
        )

    def first_trade_date(self, symbol: str) -> Optional[str]:
        """The first day Yahoo has a daily price for (YYYY-MM-DD), or None if unknown."""
        symbol = symbol.upper()
        key = self._key('first-trade', symbol)
        found = cache.get(key)
        if found is not None:
            return found or None
        bars = self.provider.get_historical_data(symbol, 'max', '1d')
        first = bars[0].time[:10] if bars else ''
        # A failed lookup is retried sooner than a found date is refreshed.
        cache.set(key, first, self.FIRST_TRADE_TTL if first else 300)
        return first or None


# Singleton instance
_stock_service: Optional[StockService] = None


def get_stock_service() -> StockService:
    """Get the singleton stock service instance."""
    global _stock_service
    if _stock_service is None:
        _stock_service = StockService()
    return _stock_service
