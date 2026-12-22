"""
Currency exchange rate service with real-time rates and fallback support.

Priority order:
1. Cached rates (1-hour TTL)
2. Open Exchange Rates API (live, needs a key)
3. ExchangeRate-API (live, needs a key)
4. Frankfurter: the European Central Bank's daily reference rates (no key)
5. Admin-configured rates from SiteSettings (set via admin panel)
6. Hardcoded fallback rates. These are only a rough guide, so money is never
   converted at them: users/fx.py refuses to, and trades across currencies
   pause until a real source answers again. They are cached for a few minutes
   only, so a real source is tried again soon.
"""

import requests
from datetime import datetime, timezone
import logging
from django.core.cache import cache
from django.conf import settings

logger = logging.getLogger(__name__)

# Last-resort hardcoded fallback rates
HARDCODED_FALLBACK_RATES = {
    'USD': 1.0,
    'EUR': 0.84,
    'GBP': 0.73,
    'INR': 90.55,
    'JPY': 152.70,
    'CAD': 1.36,
    'AUD': 1.41,
    'CHF': 0.77,
    'CNY': 6.91,
    'SGD': 1.26,
}

SUPPORTED_CURRENCIES = set(HARDCODED_FALLBACK_RATES.keys())


class CurrencyExchangeService:
    """Service for fetching real-time currency exchange rates."""

    CACHE_KEY = 'exchange_rates'
    CACHE_SOURCE_KEY = 'exchange_rates_source'
    CACHE_AS_OF_KEY = 'exchange_rates_as_of'
    CACHE_TIMEOUT = 3600  # Cache for 1 hour
    FALLBACK_CACHE_TIMEOUT = 300  # the built-in table: try the real sources again soon

    # How each source is described to people.
    SOURCE_LABELS = {
        'open_exchange_api': 'Open Exchange Rates',
        'exchangerate_api': 'ExchangeRate-API',
        'frankfurter': 'European Central Bank (via Frankfurter)',
        'admin': "Set by this site's admin",
        'hardcoded': 'Built-in fallback table (not current)',
    }
    # Sources good enough to move money at. The built-in table is not.
    TRUSTED_SOURCES = {'open_exchange_api', 'exchangerate_api', 'frankfurter', 'admin'}

    @classmethod
    def _get_api_key(cls, attr):
        return getattr(settings, attr, '') or ''

    @classmethod
    def get_rates(cls):
        """
        Get exchange rates. Checks cache first, then fetches fresh.
        Returns dict with currency codes as keys and rates-vs-USD as values.
        """
        cached = cache.get(cls.CACHE_KEY)
        if cached:
            return cached

        rates, source, as_of = cls._fetch_rates()
        timeout = cls.CACHE_TIMEOUT if source in cls.TRUSTED_SOURCES else cls.FALLBACK_CACHE_TIMEOUT
        cache.set_many({cls.CACHE_KEY: rates, cls.CACHE_SOURCE_KEY: source, cls.CACHE_AS_OF_KEY: as_of}, timeout)
        return rates

    @classmethod
    def get_rate_info(cls) -> dict:
        """Where the current rates came from: {'source', 'label', 'asOf', 'trusted'}."""
        cls.get_rates()
        source = cache.get(cls.CACHE_SOURCE_KEY) or 'hardcoded'
        return {
            'source': source,
            'label': cls.SOURCE_LABELS.get(source, source),
            'asOf': cache.get(cls.CACHE_AS_OF_KEY),
            'trusted': source in cls.TRUSTED_SOURCES,
        }

    @classmethod
    def _fetch_rates(cls):
        """Fetch exchange rates with cascading fallback. Returns (rates, source, as_of)."""
        now = datetime.now(timezone.utc).isoformat()

        # 1. Try Open Exchange Rates API
        key = cls._get_api_key('OPEN_EXCHANGE_API_KEY')
        if key:
            rates = cls._fetch_from_open_exchange(key)
            if rates:
                logger.info("Exchange rates from Open Exchange Rates API")
                return rates, 'open_exchange_api', now

        # 2. Try ExchangeRate-API
        key = cls._get_api_key('EXCHANGERATE_API_KEY')
        if key:
            rates = cls._fetch_from_exchangerate_api(key)
            if rates:
                logger.info("Exchange rates from ExchangeRate-API")
                return rates, 'exchangerate_api', now

        # 3. Frankfurter: the ECB's reference rates, published each working day. No key needed.
        rates, day = cls._fetch_from_frankfurter()
        if rates:
            logger.info("Exchange rates from Frankfurter (ECB, %s)", day)
            return rates, 'frankfurter', day or now

        # 4. Try admin-configured rates from SiteSettings
        admin_rates = cls._get_admin_rates()
        if admin_rates:
            logger.info("Exchange rates from admin panel (SiteSettings)")
            return admin_rates, 'admin', now

        # 5. Hardcoded fallback
        logger.warning("No exchange-rate source answered: using the built-in table; "
                       "trades across currencies are paused until one does")
        return HARDCODED_FALLBACK_RATES, 'hardcoded', None

    @classmethod
    def _fetch_from_frankfurter(cls):
        """(rates, date) from the ECB's reference rates, or (None, None)."""
        wanted = sorted(SUPPORTED_CURRENCIES - {'USD'})
        try:
            response = requests.get(
                'https://api.frankfurter.dev/v1/latest',
                params={'base': 'USD', 'symbols': ','.join(wanted)},
                timeout=5,
            )
            response.raise_for_status()
            data = response.json()
            rates = {code: float(value) for code, value in (data.get('rates') or {}).items()
                     if code in SUPPORTED_CURRENCIES and float(value) > 0}
            if rates:
                rates['USD'] = 1.0
                return rates, data.get('date')
        except Exception as e:
            logger.error(f"Frankfurter exchange rates error: {e}")
        return None, None

    @classmethod
    def _get_admin_rates(cls):
        """Load exchange rates configured by admin in SiteSettings."""
        try:
            from users.models import SiteSettings
            site = SiteSettings.load()
            if site.exchange_rates and isinstance(site.exchange_rates, dict) and len(site.exchange_rates) > 0:
                # Ensure USD is always 1.0
                rates = dict(site.exchange_rates)
                rates['USD'] = 1.0
                return rates
        except Exception as e:
            logger.error(f"Failed to load admin exchange rates: {e}")
        return None

    @classmethod
    def _fetch_from_open_exchange(cls, api_key):
        """Fetch from Open Exchange Rates API."""
        try:
            url = "https://openexchangerates.org/api/latest.json"
            params = {
                'app_id': api_key,
                'base': 'USD',
                'symbols': ','.join(SUPPORTED_CURRENCIES),
            }
            response = requests.get(url, params=params, timeout=5)
            response.raise_for_status()
            data = response.json()
            if 'rates' in data:
                return data['rates']
        except Exception as e:
            logger.error(f"Open Exchange Rates API error: {e}")
        return None

    @classmethod
    def _fetch_from_exchangerate_api(cls, api_key):
        """Fetch from ExchangeRate-API."""
        try:
            url = "https://api.exchangerate-api.com/v4/latest/USD"
            headers = {'Authorization': f'Bearer {api_key}'}
            response = requests.get(url, headers=headers, timeout=5)
            response.raise_for_status()
            data = response.json()
            if 'rates' in data:
                rates = {k: v for k, v in data['rates'].items() if k in SUPPORTED_CURRENCIES}
                return rates if rates else None
        except Exception as e:
            logger.error(f"ExchangeRate-API error: {e}")
        return None

    @classmethod
    def clear_cache(cls):
        """Clear cached exchange rates so next call fetches fresh."""
        cache.delete_many([cls.CACHE_KEY, cls.CACHE_SOURCE_KEY, cls.CACHE_AS_OF_KEY])

    @classmethod
    def get_status(cls):
        """Return current status of the exchange rate system."""
        try:
            rates = cls.get_rates()
            source = cache.get(cls.CACHE_SOURCE_KEY) or 'unknown'
            return {
                'success': True,
                'source': source,
                'label': cls.SOURCE_LABELS.get(source, source),
                'asOf': cache.get(cls.CACHE_AS_OF_KEY),
                'trusted': source in cls.TRUSTED_SOURCES,
                'cached': cache.get(cls.CACHE_KEY) is not None,
                'rates_count': len(rates),
                'currencies': sorted(rates.keys()),
            }
        except Exception as e:
            return {
                'success': False,
                'error': str(e),
                'source': 'error',
            }
