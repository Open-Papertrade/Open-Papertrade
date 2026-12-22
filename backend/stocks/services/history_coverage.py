"""
Whether a chart range is covered by a stock's price history.

A stock that listed two months ago has no 5-year chart. Yahoo still answers a 5-year
request with the few bars there are, and drawn across a 5-year axis they look like a
real long-term chart. The history endpoint reports coverage, so the chart can say the
range isn't available instead.
"""
from datetime import date, timedelta
from typing import Callable, Optional

# How far back each range reaches, and how much later than that its first bar may start
# and still count as covering it: weekends, holidays, and weekly bars dated to the Monday.
RANGE_SPANS = {'1M': (30, 7), '6M': (182, 14), '1Y': (365, 21), '5Y': (1826, 31)}
RANGE_ORDER = ['1D', '1W', '1M', '6M', '1Y', '5Y']


def covers(range_key: str, first_date: date, today: date) -> bool:
    """Whether prices starting on `first_date` fill `range_key` up to `today`."""
    if range_key not in RANGE_SPANS:
        return True          # intraday ranges: any listed stock has them
    days, slack = RANGE_SPANS[range_key]
    return first_date <= today - timedelta(days=days - slack)


def coverage(range_key: str, first_bar: Optional[str], today: date,
             first_trade: Callable[[], Optional[str]]) -> dict:
    """
    {'complete': True}, or {'complete': False, 'firstDate', 'availableRanges'} when the
    prices start too late for the range. `first_trade` looks up the first trading day;
    it is only called when the range isn't covered.
    """
    if range_key not in RANGE_SPANS or not first_bar:
        return {'complete': True}
    bar_date = date.fromisoformat(first_bar[:10])
    if covers(range_key, bar_date, today):
        return {'complete': True}
    start = bar_date
    looked_up = first_trade()
    if looked_up:
        found = date.fromisoformat(looked_up[:10])
        # A weekly bar is dated to its Monday, so the first day can be a few days later.
        # A much earlier date means a gap in this range's data, not a later listing.
        if found >= bar_date - timedelta(days=7):
            start = found
    return {
        'complete': False,
        'firstDate': start.isoformat(),
        'availableRanges': [r for r in RANGE_ORDER if covers(r, start, today)],
    }
