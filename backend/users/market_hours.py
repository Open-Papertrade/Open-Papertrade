"""
Market hours: is a market open right now?

Crypto symbols (containing '-USD') trade 24/7. For equities the answer comes
from, in order:

1. The exchange calendar (the `exchange_calendars` package: NYSE for the US,
   BSE for India). It knows weekends, holidays and early closes, and works
   offline.
2. Finnhub's market-status API, when the calendar has no data for today and a
   FINNHUB_API_KEY is set. India's holidays follow the lunar calendar and are
   published a year at a time, so the calendar's Indian data runs out at the
   end of the latest published year until `exchange_calendars` is upgraded.
3. A plain weekday schedule:
     - US (NYSE): 9:30 AM - 4:00 PM Eastern, Mon-Fri
     - India (NSE): 9:15 AM - 3:30 PM IST, Mon-Fri

A symbol trades on its own market's hours: .NS and .BO symbols on India's,
everything else on the US's.
"""

import logging
from datetime import datetime, time, timezone
from functools import lru_cache
from zoneinfo import ZoneInfo

logger = logging.getLogger(__name__)


MARKET_SCHEDULES = {
    'US': {
        'name': 'US (NYSE)',
        'timezone': 'America/New_York',
        'open': time(9, 30),
        'close': time(16, 0),
        'display_hours': '9:30 AM - 4:00 PM ET',
        'calendar': 'XNYS',
        'tz_label': 'ET',
    },
    'IN': {
        'name': 'India (NSE)',
        'timezone': 'Asia/Kolkata',
        'open': time(9, 15),
        'close': time(15, 30),
        'display_hours': '9:15 AM - 3:30 PM IST',
        'calendar': 'XBOM',     # BSE; NSE keeps the same holidays
        'tz_label': 'IST',
    },
}

CRYPTO_STATUS = {
    'is_open': True,
    'reason': 'Crypto markets are always open',
    'market_name': 'Crypto',
    'display_hours': '24/7',
    'source': 'local',
}


def market_for_symbol(symbol: str) -> str:
    """'CRYPTO', 'IN' or 'US': the market whose hours `symbol` trades on."""
    upper = (symbol or '').upper()
    if '-USD' in upper:
        return 'CRYPTO'
    if upper.endswith('.NS') or upper.endswith('.BO'):
        return 'IN'
    return 'US'


def _aware(now: datetime | None) -> datetime:
    if now is None:
        return datetime.now(timezone.utc)
    if now.tzinfo is None:
        return now.replace(tzinfo=timezone.utc)     # naive datetimes are taken as UTC
    return now


def _base(market: str, source: str) -> dict:
    schedule = MARKET_SCHEDULES[market]
    return {
        'market_name': schedule['name'],
        'display_hours': schedule['display_hours'],
        'source': source,
    }


def _is_market_open_schedule(market: str, now: datetime | None = None) -> dict:
    """Time-based fallback: weekday + trading-window check."""
    market = market if market in MARKET_SCHEDULES else 'US'
    schedule = MARKET_SCHEDULES[market]
    now = _aware(now).astimezone(ZoneInfo(schedule['timezone']))
    name, hours = schedule['name'], schedule['display_hours']

    # Weekend check (Monday=0, Sunday=6)
    if now.weekday() >= 5:
        return {'is_open': False,
                'reason': f'{name} is closed on weekends. Trading hours: {hours}, Mon-Fri.',
                **_base(market, 'schedule')}

    # Time window check
    if now.time() < schedule['open'] or now.time() >= schedule['close']:
        return {'is_open': False,
                'reason': f'{name} is closed. Trading hours: {hours}, Mon-Fri.',
                **_base(market, 'schedule')}

    return {'is_open': True, 'reason': f'{name} is open', **_base(market, 'schedule')}


@lru_cache(maxsize=None)
def _calendar(market: str):
    """The exchange calendar for `market`, or None if exchange_calendars isn't available."""
    try:
        import exchange_calendars
    except ImportError:
        logger.warning('exchange_calendars is not installed; market holidays come from Finnhub or not at all')
        return None
    try:
        return exchange_calendars.get_calendar(MARKET_SCHEDULES[market]['calendar'])
    except Exception:
        logger.exception('Could not load the %s exchange calendar', market)
        return None


@lru_cache(maxsize=64)
def _warn_no_calendar_data(market: str, day) -> None:
    """Log once per market and day, not on every check."""
    logger.warning('The %s exchange calendar has no data for %s, so holidays come from Finnhub or '
                   'are not known. Upgrade exchange_calendars for the latest holiday lists.', market, day)


def _holiday_name(calendar, day) -> str | None:
    try:
        names = calendar.regular_holidays.holidays(day, day, return_name=True)
    except Exception:       # no named holidays (BSE's are all ad hoc), or an older API
        return None
    return str(names.iloc[0]) if len(names) else None


def _calendar_status(market: str, now: datetime) -> dict | None:
    """Open or closed according to the exchange calendar; None when it can't say for `now`."""
    calendar = _calendar(market)
    if calendar is None:
        return None
    import pandas as pd

    schedule = MARKET_SCHEDULES[market]
    tz = ZoneInfo(schedule['timezone'])
    local = now.astimezone(tz)
    day = pd.Timestamp(local.date())
    if day < calendar.first_session or day > calendar.last_session:
        _warn_no_calendar_data(market, local.date())
        return None

    name, hours = schedule['name'], schedule['display_hours']
    base = _base(market, 'calendar')
    if local.weekday() >= 5:
        return {'is_open': False,
                'reason': f'{name} is closed on weekends. Trading hours: {hours}, Mon-Fri.', **base}
    if not calendar.is_session(day):
        holiday = _holiday_name(calendar, day)
        reason = (f'{name} is closed for {holiday}. Trading hours: {hours}, Mon-Fri.' if holiday
                  else f'{name} is closed today for a market holiday. Trading hours: {hours}, Mon-Fri.')
        return {'is_open': False, 'reason': reason, 'holiday': holiday or 'Market holiday', **base}

    opens = calendar.session_open(day).to_pydatetime()
    closes = calendar.session_close(day).to_pydatetime()
    close_local = closes.astimezone(tz)
    early = close_local.time() < schedule['close']
    close_text = f"{close_local.strftime('%I:%M %p').lstrip('0')} {schedule['tz_label']}"
    if opens <= now < closes:
        status = {'is_open': True, 'reason': f'{name} is open', **base}
        if early:
            status['reason'] = f'{name} is open and closes early today, at {close_text}'
            status['closes_early_at'] = closes.isoformat()
        return status
    if early and now >= closes:
        return {'is_open': False,
                'reason': f'{name} closed early today, at {close_text}. Trading hours: {hours}, Mon-Fri.',
                **base}
    return {'is_open': False, 'reason': f'{name} is closed. Trading hours: {hours}, Mon-Fri.', **base}


def _finnhub_status(market: str) -> dict | None:
    """Finnhub's real-time status, or None when it isn't configured or reachable."""
    try:
        from stocks.services import get_stock_service
        status = get_stock_service().get_market_status(market)
    except Exception as e:
        logger.warning(f"Finnhub market status unavailable, falling back to schedule: {e}")
        return None
    if status is None:
        return None
    schedule = MARKET_SCHEDULES[market]
    name, hours = schedule['name'], schedule['display_hours']
    base = _base(market, 'finnhub')
    if status.get('isOpen', False):
        return {'is_open': True, 'reason': f'{name} is open', **base}
    holiday = status.get('holiday')
    reason = (f'{name} is closed for {holiday}. Trading hours: {hours}, Mon-Fri.' if holiday
              else f'{name} is closed. Trading hours: {hours}, Mon-Fri.')
    return {'is_open': False, 'reason': reason, 'holiday': holiday, **base}


def market_status(market: str, now: datetime | None = None) -> dict:
    """
    Is `market` ('US' or 'IN') open at `now` (default: right now)?

    Returns a dict with keys: is_open, reason, market_name, display_hours,
    source ('calendar', 'finnhub' or 'schedule'), and holiday when closed for one.
    When `now` is given (tests, replays), Finnhub isn't asked.
    """
    market = market if market in MARKET_SCHEDULES else 'US'
    explicit = now is not None
    now = _aware(now)
    status = _calendar_status(market, now)
    if status is None and not explicit:
        status = _finnhub_status(market)
    return status or _is_market_open_schedule(market, now)


def is_market_open(market: str, symbol: str, now: datetime | None = None) -> dict:
    """
    Check whether `symbol` can trade right now.

    The symbol's own market decides the hours (see market_for_symbol). `market`,
    the account's market, is accepted for compatibility and doesn't change the
    answer: someone on the India market selling a US stock needs the US open.

    Returns:
        dict with keys: is_open, reason, market_name, display_hours, source
    """
    symbol_market = market_for_symbol(symbol)
    if symbol_market == 'CRYPTO':
        return dict(CRYPTO_STATUS)
    return market_status(symbol_market, now)


def is_symbol_valid_for_market(symbol: str, market: str) -> tuple[bool, str]:
    """
    Check whether a symbol is valid for the given market.

    Crypto (-USD) is always allowed regardless of market.
    Indian market (IN) requires .NS or .BO suffix.
    US market requires symbol NOT to end with .NS or .BO.

    Returns:
        (is_valid, error_message) — error_message is empty when valid.
    """
    upper = symbol.upper()

    # Crypto is market-agnostic
    if '-USD' in upper:
        return True, ''

    is_indian_symbol = upper.endswith('.NS') or upper.endswith('.BO')

    if market == 'IN' and not is_indian_symbol:
        return False, f'{symbol} is not available in the India (NSE/BSE) market'

    if market == 'US' and is_indian_symbol:
        return False, f'{symbol} is not available in the US market'

    return True, ''
