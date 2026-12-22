"""
XP and Rank service for paper trading app.
"""

from datetime import timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone

from .models import PortfolioSnapshot, Trade, UserProfile, XpAward

# Rank ladder: (level, title, xp_required)
RANK_LADDER = [
    (1, 'Retail Trader', 0),
    (2, 'Day Trader', 500),
    (3, 'Swing Trader', 1500),
    (4, 'Floor Trader', 4000),
    (5, 'Fund Manager', 8000),
    (6, 'Market Maker', 15000),
    (7, 'Wall Street Legend', 30000),
]

# XP rewards how someone trades, not how much. Trading more than a few times a day
# earns nothing extra, a quick in-and-out earns nothing for the profit, and the
# biggest steady award is for a calendar month that ends up without a deep drawdown.
XP_TRADE_EXECUTED = 10          # per trade, for the first TRADE_XP_PER_DAY trades of a day
TRADE_XP_PER_DAY = 3
XP_FIRST_TRADE_BONUS = 75       # once
XP_PROFITABLE_SELL = 50         # a sell above the average cost, of a position held at least a day
MIN_HOLD_FOR_PROFIT_XP = timedelta(days=1)
XP_ACHIEVEMENT_UNLOCKED = 100   # once per achievement
XP_STEADY_MONTH = 200           # a month with a gain and a drawdown under STEADY_MONTH_MAX_DRAWDOWN
STEADY_MONTH_MAX_DRAWDOWN = Decimal('0.10')
STEADY_MONTH_MIN_SNAPSHOTS = 10


def get_rank_for_xp(xp):
    """Return (level, rank_title) for a given XP amount."""
    result_level, result_rank = 1, 'Retail Trader'
    for level, title, required in RANK_LADDER:
        if xp >= required:
            result_level, result_rank = level, title
    return result_level, result_rank


def award_xp(user, amount, kind='manual', key=None):
    """Give `amount` XP once for (kind, key), recorded in XpAward. Returns the XP given (0 if already given)."""
    if amount <= 0:
        return 0
    key = str(key if key is not None else timezone.now().isoformat())
    try:
        with transaction.atomic():
            XpAward.objects.create(user=user, kind=kind, key=key, amount=amount)
            UserProfile.objects.filter(pk=user.pk).update(xp=F('xp') + amount)
            user.refresh_from_db(fields=['xp'])
            user.level, user.rank = get_rank_for_xp(user.xp)
            user.save(update_fields=['rank', 'level'])
    except IntegrityError:
        return 0        # already given for this (kind, key)
    return amount


def _held_long_enough(user, trade) -> bool:
    """Whether the shares sold were bought at least MIN_HOLD_FOR_PROFIT_XP before the sell."""
    last_buy = (Trade.objects.filter(user=user, symbol=trade.symbol, trade_type='BUY',
                                     executed_at__lte=trade.executed_at)
                .order_by('-executed_at').values_list('executed_at', flat=True).first())
    return last_buy is not None and trade.executed_at - last_buy >= MIN_HOLD_FOR_PROFIT_XP


def award_trade_xp(user, trade, avg_buy_price=None):
    """XP for one of the person's own fills. Returns the XP given."""
    gained = 0
    day = timezone.localdate(trade.executed_at)
    trade_awards_today = XpAward.objects.filter(user=user, kind='trade', key__startswith=f'{day.isoformat()}:').count()
    if trade_awards_today < TRADE_XP_PER_DAY:
        gained += award_xp(user, XP_TRADE_EXECUTED, 'trade', f'{day.isoformat()}:{trade.pk}')

    gained += award_xp(user, XP_FIRST_TRADE_BONUS, 'first_trade', 'first')

    if (trade.trade_type == 'SELL' and avg_buy_price is not None and float(trade.price) > avg_buy_price
            and _held_long_enough(user, trade)):
        gained += award_xp(user, XP_PROFITABLE_SELL, 'profitable_sell', trade.pk)
    return gained


def award_achievement_xp(user, new_achievements):
    """XP for newly unlocked achievements, once each. Returns the XP given."""
    return sum(award_xp(user, XP_ACHIEVEMENT_UNLOCKED, 'achievement', a.get('id') if isinstance(a, dict) else a)
               for a in new_achievements or [])


def steady_month(snapshots) -> bool:
    """Whether a month's daily snapshots (oldest first) show a gain and a drawdown under the limit.

    Gain is measured net of money moved in or out (contributed), so a transfer
    is not a gain. Drawdown is the deepest fall from a high within the month.
    """
    if len(snapshots) < STEADY_MONTH_MIN_SNAPSHOTS:
        return False
    if len({snap.currency for snap in snapshots}) > 1:
        return False        # the account switched currency mid-month; the values don't compare
    first, last = snapshots[0], snapshots[-1]
    gain = (last.total_value - last.contributed) - (first.total_value - first.contributed)
    if gain <= 0:
        return False
    peak = None
    for snap in snapshots:
        value = snap.total_value - snap.contributed + first.contributed   # transfers taken out
        peak = value if peak is None or value > peak else peak
        if peak > 0 and (peak - value) / peak >= STEADY_MONTH_MAX_DRAWDOWN:
            return False
    return True


def award_steady_months(today=None) -> int:
    """XP for each account's last finished month, when it was steady. Safe to run often. Returns awards given."""
    today = today or timezone.localdate()
    month_end = today.replace(day=1) - timedelta(days=1)
    month_start = month_end.replace(day=1)
    key = month_start.strftime('%Y-%m')
    done = XpAward.objects.filter(kind='steady_month', key=key).values('user_id')
    snapshots_by_user: dict = {}
    for snap in (PortfolioSnapshot.objects
                 .filter(date__gte=month_start, date__lte=month_end, user__is_agent=False)
                 .exclude(user_id__in=done).order_by('date')):
        snapshots_by_user.setdefault(snap.user_id, []).append(snap)
    given = 0
    for user_id, snapshots in snapshots_by_user.items():
        if steady_month(snapshots):
            user = UserProfile.objects.get(pk=user_id)
            given += 1 if award_xp(user, XP_STEADY_MONTH, 'steady_month', key) else 0
    return given


def get_rank_info(user):
    """Get full rank info for a user."""
    return {
        'level': user.level,
        'rank': user.rank,
        'xp': user.xp,
        'nextRank': get_next_rank_info(user.xp),
    }


def get_next_rank_info(xp):
    """Get info about the next rank."""
    for level, title, required in RANK_LADDER:
        if xp < required:
            return {
                'level': level,
                'rank': title,
                'xpRequired': required,
                'xpRemaining': required - xp,
            }
    # Already at max rank
    return None
