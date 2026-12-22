"""
Copy trading business logic.
Handles dispatching, executing, and processing copy trades.
"""

from __future__ import annotations

import logging
from datetime import timedelta
from decimal import Decimal, ROUND_DOWN

from django.db import transaction
from django.utils import timezone

from . import fx
from .market_hours import is_market_open
from .models import (
    UserProfile, Trade, Holding, CopyRelationship, CopyTrade, TraderFollow,
)
from .trading import TradeRejected, apply_fill, live_quote

logger = logging.getLogger(__name__)

DELAY_MAP = {
    'NONE': timedelta(0),
    '1H': timedelta(hours=1),
    '6H': timedelta(hours=6),
    '24H': timedelta(hours=24),
}


def dispatch_copy_trades(source_trade: Trade):
    """
    Called after a leader executes a trade.
    Creates CopyTrade records for all active copiers.
    Immediate copies are executed inline, at the leader's fill price (the same
    moment's live price). Delayed copies are saved as PENDING and filled at the
    live price when they come due (see process_pending_copy_trades).
    """
    relationships = CopyRelationship.objects.filter(
        leader=source_trade.user,
        status=CopyRelationship.ACTIVE,
    ).select_related('copier')

    for rel in relationships:
        # Skip sell copies if disabled
        if source_trade.trade_type == 'SELL' and not rel.copy_sells:
            continue

        delay = DELAY_MAP.get(rel.trade_delay, timedelta(0))
        scheduled_at = source_trade.executed_at + delay

        # Calculate copy shares
        copy_shares = _calculate_copy_shares(rel, source_trade)
        if copy_shares <= 0:
            continue

        copy_trade = CopyTrade.objects.create(
            copy_relationship=rel,
            source_trade=source_trade,
            status=CopyTrade.PENDING,
            scheduled_at=scheduled_at,
            source_symbol=source_trade.symbol,
            source_trade_type=source_trade.trade_type,
            source_shares=source_trade.shares,
            source_price=source_trade.price,
            copy_shares=copy_shares,
        )

        if delay == timedelta(0):
            execute_copy_trade(copy_trade, source_trade.price)


def execute_copy_trade(copy_trade: CopyTrade, price: Decimal):
    """
    Execute one copy trade on the copier's account at `price`.

    It's paid from, and credited to, the relationship's allocation
    (remaining_funds), never the copier's buying power: the allocation was set
    aside from buying power when copying started. A copied SELL sells what the
    copier holds when that's less than the copy size.
    """
    rel = copy_trade.copy_relationship
    source = copy_trade.source_trade
    try:
        fill = apply_fill(
            rel.copier_id, copy_trade.source_symbol, copy_trade.source_trade_type,
            copy_trade.copy_shares, price,
            currency=source.currency if source else 'USD',
            name=source.name if source else copy_trade.source_symbol,
            pot_id=rel.pk,
            sell_up_to=True,
        )
    except TradeRejected as rejected:
        if rejected.code == 'no_position':
            _skip_copy(copy_trade, 'No holding to sell')
        elif rejected.code == 'copy_inactive':
            _fail_copy(copy_trade, 'Relationship no longer active')
        elif rejected.code == 'insufficient_allocated_funds':
            _fail_copy(copy_trade, 'Insufficient allocated funds')
        else:
            _fail_copy(copy_trade, rejected.message[:200])
        return
    except Exception as e:
        logger.exception('Copy trade execution failed: %s', e)
        _fail_copy(copy_trade, str(e)[:200])
        return

    copy_trade.copy_shares = fill.trade.shares
    _complete_copy(copy_trade, fill.trade, fill.trade.price)


def mirror_portfolio(copier: UserProfile, leader: UserProfile, allocated_funds: Decimal, trade_delay: str = 'NONE') -> dict:
    """
    One-click mirror: replicate the leader's current portfolio at today's prices.

    The allocation is set aside from buying power, as when copying starts, and
    split across the leader's holdings by their current market value. Holdings
    whose market is closed, or that have no live price, are skipped and listed.
    Returns dict with relationship and list of executed copy trades.
    """
    priced, skipped = [], []
    for h in Holding.objects.filter(user=leader, shares__gt=0):
        market = is_market_open('US', h.symbol)
        if not market['is_open']:
            skipped.append({'symbol': h.symbol, 'reason': market['reason']})
            continue
        quote = live_quote(h.symbol)
        if quote is None:
            skipped.append({'symbol': h.symbol, 'reason': 'No live price right now'})
            continue
        priced.append((h, quote))
    if skipped and not priced:
        return {'error': 'None of this trader\'s holdings can be bought right now: '
                         + '; '.join(f"{s['symbol']}: {s['reason']}" for s in skipped)}

    with transaction.atomic():
        copier = UserProfile.objects.select_for_update().get(pk=copier.pk)
        rel = CopyRelationship.objects.select_for_update().filter(copier=copier, leader=leader).first()
        if rel is not None and rel.status == CopyRelationship.ACTIVE:
            return {'error': 'Already copying this trader'}
        refund = rel.remaining_funds if rel is not None and rel.status == CopyRelationship.PAUSED else Decimal('0')
        if allocated_funds > copier.buying_power + refund:
            return {'error': 'Insufficient buying power'}

        if rel is None:
            rel = CopyRelationship.objects.create(
                copier=copier, leader=leader,
                allocated_funds=allocated_funds, remaining_funds=allocated_funds,
                trade_delay=trade_delay,
            )
        else:
            rel.status = CopyRelationship.ACTIVE
            rel.allocated_funds = allocated_funds
            rel.remaining_funds = allocated_funds
            rel.trade_delay = trade_delay
            rel.stopped_at = None
            rel.save()

        # Set the allocation aside (a paused relationship's leftover comes back first).
        copier.buying_power += refund - allocated_funds
        copier.save(update_fields=['buying_power', 'updated_at'])
        TraderFollow.objects.get_or_create(follower=copier, leader=leader)

        # Weigh each holding by its value in the copier's currency: the leader may hold
        # stocks priced in several currencies, and the allocation is in the copier's.
        copier_currency = fx.account_currency(copier)
        valued = []
        for h, quote in priced:
            try:
                price_in_copier_currency = quote.price * fx.rate(quote.currency, copier_currency)
            except fx.FxUnavailable:
                skipped.append({'symbol': h.symbol, 'reason': f'No exchange rate for {quote.currency}'})
                continue
            valued.append((h, quote, price_in_copier_currency))
        leader_value = sum(h.shares * price for h, _, price in valued)
        if leader_value <= 0:
            return {'relationship': rel.to_dict(), 'trades': [], 'skipped': skipped,
                    'message': 'Leader has no holdings to mirror'}

        executed = []
        now = timezone.now()
        for h, quote, price_in_copier_currency in valued:
            weight = (h.shares * price_in_copier_currency) / leader_value
            shares = (allocated_funds * weight / price_in_copier_currency).quantize(
                Decimal('1'), rounding=ROUND_DOWN)
            if shares <= 0:
                continue
            try:
                fill = apply_fill(copier.pk, h.symbol, 'BUY', shares, quote.price,
                                  currency=quote.currency, name=h.name or quote.name, pot_id=rel.pk)
            except TradeRejected as rejected:
                skipped.append({'symbol': h.symbol, 'reason': rejected.message})
                continue
            CopyTrade.objects.create(
                copy_relationship=rel,
                source_trade=None,
                executed_trade=fill.trade,
                status=CopyTrade.EXECUTED,
                scheduled_at=now,
                executed_at=now,
                source_symbol=h.symbol,
                source_trade_type='BUY',
                source_shares=h.shares,
                source_price=quote.price,
                copy_shares=shares,
                copy_price=quote.price,
            )
            executed.append(fill.trade)

        rel.refresh_from_db()
        return {
            'relationship': rel.to_dict(),
            'trades': [{'symbol': t.symbol, 'shares': float(t.shares), 'price': float(t.price)} for t in executed],
            'mirrored': len(executed),
            'skipped': skipped,
        }


def process_pending_copy_trades(user: UserProfile = None):
    """
    Fill pending (delayed) copy trades whose scheduled_at has passed, at the
    live price. A copy whose market is closed, or that has no live price yet,
    stays pending for the next run.
    If user is provided, only process that user's pending trades.
    Returns the number of copy trades executed, failed or skipped.
    """
    qs = CopyTrade.objects.filter(
        status=CopyTrade.PENDING,
        scheduled_at__lte=timezone.now(),
    ).select_related('copy_relationship', 'source_trade').order_by('scheduled_at')

    if user:
        qs = qs.filter(copy_relationship__copier=user)

    count = 0
    quotes = {}
    for ct in qs:
        if ct.copy_relationship.status != CopyRelationship.ACTIVE:
            _fail_copy(ct, 'Relationship no longer active')
            count += 1
            continue
        if not is_market_open('US', ct.source_symbol)['is_open']:
            continue
        if ct.source_symbol not in quotes:
            quotes[ct.source_symbol] = live_quote(ct.source_symbol)
        quote = quotes[ct.source_symbol]
        if quote is None:
            continue
        # Lock the row and re-check it, so a second worker (or a dashboard visit) can't fill it twice.
        with transaction.atomic():
            locked = CopyTrade.objects.select_for_update().filter(pk=ct.pk, status=CopyTrade.PENDING).first()
            if locked is None:
                continue
            execute_copy_trade(locked, quote.price)
        count += 1

    return count


def get_copy_performance(copier: UserProfile) -> dict:
    """Compare copy trading P&L vs manual trading P&L."""
    # Copy trades P&L
    copy_rels = CopyRelationship.objects.filter(copier=copier)
    copy_pnl = Decimal('0')
    copy_trades_count = 0

    for rel in copy_rels:
        copy_pnl += rel.allocated_funds - rel.remaining_funds  # invested amount
        executed_trades = CopyTrade.objects.filter(
            copy_relationship=rel, status=CopyTrade.EXECUTED
        ).select_related('executed_trade')

        for ct in executed_trades:
            if ct.executed_trade and ct.executed_trade.trade_type == 'SELL' and ct.copy_price:
                # This is a sell — find buy avg for P&L
                copy_pnl += ct.executed_trade.total
            copy_trades_count += 1

    # Manual trades = all trades that are NOT from copy trading
    copy_trade_ids = set(
        CopyTrade.objects.filter(
            copy_relationship__copier=copier, executed_trade__isnull=False
        ).values_list('executed_trade_id', flat=True)
    )
    manual_trades = Trade.objects.filter(user=copier).exclude(id__in=copy_trade_ids)

    manual_sells = manual_trades.filter(trade_type='SELL')
    manual_pnl = Decimal('0')
    copier_currency = fx.account_currency(copier)
    for sell in manual_sells:
        buys = manual_trades.filter(symbol=sell.symbol, trade_type='BUY', executed_at__lte=sell.executed_at)
        if buys.exists():
            total_cost = sum(b.price * b.shares for b in buys)
            total_shares = sum(b.shares for b in buys)
            avg_buy = total_cost / total_shares if total_shares > 0 else Decimal('0')
            profit = (sell.price - avg_buy) * sell.shares      # in the stock's currency
            try:
                manual_pnl += profit * fx.rate(sell.currency, copier_currency)
            except fx.FxUnavailable:
                # Adding it unconverted would mix currencies; leave it out and say so in the log.
                logger.warning('copy stats: no rate for %s; sell %s left out of manual P&L', sell.currency, sell.pk)

    return {
        'copyTradesCount': copy_trades_count,
        'copyInvested': float(sum(r.allocated_funds - r.remaining_funds for r in copy_rels)),
        'manualTradesCount': manual_trades.count(),
        'manualRealizedPnl': float(manual_pnl),
        'activeRelationships': copy_rels.filter(status=CopyRelationship.ACTIVE).count(),
    }


# ── Helpers ──────────────────────────────────────────────────────

def _calculate_copy_shares(rel: CopyRelationship, source_trade: Trade) -> Decimal:
    """Calculate how many shares the copier should trade."""
    if not rel.proportional_sizing:
        return source_trade.shares

    # Proportional: the copier's allocation as a share of the leader's account value.
    # The two accounts and the stock may each be in a different currency.
    from .valuation import value_account

    leader_account = value_account(rel.leader)
    copier_currency = fx.account_currency(rel.copier)
    try:
        allocated = rel.allocated_funds * fx.rate(copier_currency, leader_account.currency)
        price_for_copier = source_trade.price * fx.rate(source_trade.currency, copier_currency)
    except fx.FxUnavailable:
        logger.warning('copy trading: no exchange rate to size a copy of trade %s', source_trade.pk)
        return Decimal('0')
    if leader_account.total <= 0 or price_for_copier <= 0:
        return Decimal('0')

    raw_shares = source_trade.shares * allocated / leader_account.total

    # Apply max trade percent cap
    max_amount = rel.remaining_funds * (rel.max_trade_percent / Decimal('100'))
    if raw_shares * price_for_copier > max_amount:
        raw_shares = max_amount / price_for_copier

    return raw_shares.quantize(Decimal('1'), rounding=ROUND_DOWN)


def _complete_copy(ct: CopyTrade, trade: Trade, price: Decimal):
    ct.status = CopyTrade.EXECUTED
    ct.executed_trade = trade
    ct.executed_at = timezone.now()
    ct.copy_price = price
    ct.save()


def _fail_copy(ct: CopyTrade, reason: str):
    ct.status = CopyTrade.FAILED
    ct.failure_reason = reason
    ct.executed_at = timezone.now()
    ct.save()


def _skip_copy(ct: CopyTrade, reason: str):
    ct.status = CopyTrade.SKIPPED
    ct.failure_reason = reason
    ct.executed_at = timezone.now()
    ct.save()
