"""
Background jobs, run by `python manage.py run_worker` (see that command).

Every job is safe to run again, or from two places at once: before changing
anything it re-checks the row under a lock (or with a conditional update).
Each returns a small dict of counts for the worker's log.
"""
from __future__ import annotations

import logging
from collections import Counter
from datetime import time
from zoneinfo import ZoneInfo

from django.utils import timezone

from .benchmarks.runs import finalize_expired_runs
from .copy_trading_service import process_pending_copy_trades
from .email_service import send_price_alert_email
from .models import Holding, LimitOrder, PortfolioSnapshot, PriceAlert, UserProfile
from .trading import cached_quotes, try_fill_limit_order
from .valuation import value_accounts

logger = logging.getLogger(__name__)

NEW_YORK = ZoneInfo('America/New_York')
SNAPSHOT_AFTER = time(16, 30)       # New York time: after the US close (India's market closes earlier)
SNAPSHOT_BATCH = 500


def fill_limit_orders(now=None) -> dict:
    """Fill pending limit orders whose limit the live price has reached; expire overdue ones.

    A cached quote screens each order first, so a fresh quote is fetched only
    for orders that look fillable. Orders fill only while their market is open.
    """
    now = now or timezone.now()
    pending = list(LimitOrder.objects.filter(status='PENDING'))
    if not pending:
        return {}
    quotes = cached_quotes({o.symbol for o in pending})
    counts = Counter()
    for order in pending:
        try:
            outcome = try_fill_limit_order(order.pk, now=now, check_quote=quotes.get(order.symbol.upper()))
        except Exception:
            logger.exception('jobs: filling limit order %s failed', order.pk)
            counts['errors'] += 1
            continue
        counts[outcome.status] += 1
    counts.pop('waiting', None)
    return dict(counts)


def _wants_alert_email(user) -> bool:
    try:
        return bool(user.settings.notify_price_alerts)
    except Exception:       # no UserSettings row: the default is on
        return True


def check_price_alerts(now=None) -> dict:
    """Trigger alerts whose price crossed the target, turn them off, and email the owner.

    The owner gets an email when price alert notifications are on in their
    settings and the site's email is configured. The alert is marked triggered
    either way, so the web app shows it.
    """
    now = now or timezone.now()
    alerts = list(PriceAlert.objects.filter(enabled=True, triggered=False).select_related('user', 'user__settings'))
    if not alerts:
        return {}
    quotes = cached_quotes({a.symbol for a in alerts})
    counts = Counter()
    for alert in alerts:
        quote = quotes.get(alert.symbol.upper())
        if quote is None:
            continue
        crossed = quote.price >= alert.target_price if alert.condition == 'above' else quote.price <= alert.target_price
        if not crossed:
            continue
        claimed = PriceAlert.objects.filter(pk=alert.pk, enabled=True, triggered=False).update(
            triggered=True, enabled=False, triggered_at=now, triggered_price=quote.price,
        )
        if not claimed:
            continue        # turned off, or triggered by another worker, in the meantime
        counts['triggered'] += 1
        if _wants_alert_email(alert.user):
            sent, error = send_price_alert_email(alert, quote.price)
            counts['emailed' if sent else 'email_skipped'] += 1
            if not sent:
                logger.info('jobs: alert %s triggered; no email sent (%s)', alert.pk, error)
    return dict(counts)


def process_copy_trades(now=None) -> dict:
    """Fill delayed copy trades that have come due, at the live price."""
    count = process_pending_copy_trades()
    return {'processed': count} if count else {}


def finalize_benchmark_runs(now=None) -> dict:
    """Score benchmark runs whose deadline has passed."""
    count = finalize_expired_runs(now)
    return {'finalized': count} if count else {}


def take_portfolio_snapshots(now=None, force: bool = False) -> dict:
    """Record each trader's portfolio value for today (New York date), once a day.

    Runs after 4:30 PM New York time, when the US market has closed (unless
    `force`). Accounts already snapshotted today are skipped, so running it
    again changes nothing. Agent accounts and accounts that have never traded
    are left out.
    """
    now = now or timezone.now()
    local = now.astimezone(NEW_YORK)
    if not force and local.time() < SNAPSHOT_AFTER:
        return {}
    day = local.date()
    done = PortfolioSnapshot.objects.filter(date=day).values('user_id')
    users = list(
        UserProfile.objects.filter(is_agent=False, trades__isnull=False).distinct()
        .exclude(id__in=done).select_related('settings')
    )
    if not users:
        return {}
    symbols = Holding.objects.filter(user__in=users, shares__gt=0).values_list('symbol', flat=True).distinct()
    quotes = cached_quotes(symbols)

    created = 0
    for start in range(0, len(users), SNAPSHOT_BATCH):
        batch = users[start:start + SNAPSHOT_BATCH]
        valuations = value_accounts(batch, quotes)
        snapshots = [
            PortfolioSnapshot(
                user=user, date=day, currency=v.currency,
                cash=v.cash, reserved=v.reserved, allocated=v.allocated,
                holdings_value=v.holdings_value, cost_basis=v.cost_basis,
                total_value=v.total, contributed=v.contributed,
                prices_missing=v.prices_missing, created_at=now,
            )
            for user, v in ((u, valuations[u.pk]) for u in batch)
        ]
        PortfolioSnapshot.objects.bulk_create(snapshots, ignore_conflicts=True)
        created += len(snapshots)
    return {'snapshots': created, 'date': day.isoformat()}


def check_model_signals(now=None) -> dict:
    """Check connected models' buy/sell answers against the real price once their days have passed."""
    from .signals import resolve_signals

    settled = resolve_signals(now=now)
    return {'checked': settled} if settled else {}


def award_steady_months(now=None) -> dict:
    """XP for last month, for accounts that grew it without a deep drawdown. Each month is rewarded once."""
    from .xp_service import award_steady_months as award

    now = now or timezone.now()
    given = award(today=now.astimezone(NEW_YORK).date())
    return {'steadyMonths': given} if given else {}


# name -> (function, seconds between runs)
JOBS = {
    'fill_limit_orders': (fill_limit_orders, 60),
    'check_price_alerts': (check_price_alerts, 60),
    'process_copy_trades': (process_copy_trades, 60),
    'finalize_benchmark_runs': (finalize_benchmark_runs, 300),
    'take_portfolio_snapshots': (take_portfolio_snapshots, 900),
    'check_model_signals': (check_model_signals, 3600),
    'award_steady_months': (award_steady_months, 6 * 3600),
}
