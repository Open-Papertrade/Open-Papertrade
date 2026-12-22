"""
One-time repair for trades made before currency conversion existed.

Those trades moved their total straight into or out of the account's cash,
whatever currency the stock was priced in: a dollar account buying 6,678 rupees
of stock was charged 6,678 dollars. This works out what each of them should
have moved and corrects the account's cash by the difference.

Three things to know:
  * The exchange rate at the time of each trade was never stored, so the
    correction uses today's rate.
  * It assumes the account has always been in its current currency.
  * It's safe to run twice. A corrected trade is marked with the amount it
    should have moved (Trade.settled_amount), and only unmarked trades are
    looked at.

An account is left untouched when the correction would take its cash below
zero (it sold a stock priced in a weaker currency and has spent the proceeds).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal

from django.db import transaction

from . import fx
from .models import CopyRelationship, CopyTrade, LimitOrder, Trade, UserProfile
from .trading import ZERO, order_total


@dataclass
class AccountRepair:
    username: str
    currency: str
    trades_marked: int = 0
    orders_marked: int = 0
    buying_power_before: Decimal = ZERO
    buying_power_change: Decimal = ZERO
    pot_changes: dict = field(default_factory=dict)     # {copy relationship id: change}
    lines: list = field(default_factory=list)           # what was found, for the report
    skipped: str = ''                                   # why nothing was changed, when set

    @property
    def changed(self) -> bool:
        return bool(self.buying_power_change or any(self.pot_changes.values()))

    @property
    def buying_power_after(self) -> Decimal:
        return self.buying_power_before + self.buying_power_change


def repair_account(user_id, *, apply: bool) -> AccountRepair:
    """Work out, and with apply=True make, the correction for one account."""
    with transaction.atomic():
        # Lock order: limit orders, then the user, then copy relationships (as fills do).
        orders = list(LimitOrder.objects.select_for_update().filter(
            user_id=user_id, status='PENDING', trade_type='BUY', reserved_amount__isnull=True))
        user = UserProfile.objects.select_for_update().get(pk=user_id)
        currency = fx.account_currency(user)
        report = AccountRepair(username=user.username, currency=currency, buying_power_before=user.buying_power)

        trades = list(Trade.objects.filter(user=user, settled_amount__isnull=True).order_by('executed_at'))
        if not trades and not orders:
            return report

        pots = {pot.pk: pot for pot in CopyRelationship.objects.select_for_update().filter(copier=user)}
        # A copied trade paid from, or into, its copy allocation rather than buying power.
        pot_of_trade = dict(CopyTrade.objects.filter(
            executed_trade__in=trades).values_list('executed_trade_id', 'copy_relationship_id'))

        try:
            for trade in trades:
                buying = trade.trade_type == 'BUY'
                trade.settled_amount = fx.convert(trade.total, trade.currency, currency,
                                                  fx.CHARGE if buying else fx.CREDIT)
                trade.settled_currency = currency
                # A buy took `total` and should have taken `settled_amount`; a sell gave
                # `total` and should have given `settled_amount`.
                change = (trade.total - trade.settled_amount) if buying else (trade.settled_amount - trade.total)
                if not change:
                    continue
                pot = pots.get(pot_of_trade.get(trade.pk))
                if pot is not None and pot.status != CopyRelationship.STOPPED:
                    report.pot_changes[pot.pk] = report.pot_changes.get(pot.pk, ZERO) + change
                else:       # its own trade, or a copy whose allocation has since gone back to buying power
                    report.buying_power_change += change
                report.lines.append(
                    f'{trade.trade_type} {trade.shares.normalize():f} {trade.symbol}: moved '
                    f'{trade.total} {currency}, should have moved {trade.settled_amount} {currency} '
                    f'({trade.total} {trade.currency}); correction {change:+}')

            for order in orders:
                raw = order_total(order.shares, order.limit_price)
                order.reserved_amount = fx.convert(raw, order.currency, currency, fx.CHARGE)
                change = raw - order.reserved_amount
                if change:
                    report.buying_power_change += change
                    report.lines.append(
                        f'pending limit BUY {order.shares.normalize():f} {order.symbol}: set aside '
                        f'{raw} {currency}, should be {order.reserved_amount} {currency}; correction {change:+}')
        except fx.FxUnavailable as missing:
            report.skipped = f'no exchange rate for {missing.currency}'
            return report

        if report.buying_power_after < 0:
            report.skipped = (f'the correction ({report.buying_power_change:+}) would take buying power '
                              f'below zero (it is {user.buying_power})')
            return report
        for pot_id, change in report.pot_changes.items():
            if pots[pot_id].remaining_funds + change < 0:
                report.skipped = 'the correction would take a copy allocation below zero'
                return report

        report.trades_marked, report.orders_marked = len(trades), len(orders)
        if not apply:
            return report

        Trade.objects.bulk_update(trades, ['settled_amount', 'settled_currency'], batch_size=500)
        LimitOrder.objects.bulk_update(orders, ['reserved_amount'], batch_size=500)
        if report.buying_power_change:
            user.buying_power += report.buying_power_change
            user.save(update_fields=['buying_power', 'updated_at'])
        for pot_id, change in report.pot_changes.items():
            if change:
                pots[pot_id].remaining_funds += change
                pots[pot_id].save(update_fields=['remaining_funds'])
        return report


def repair_accounts(*, apply: bool, username: str | None = None) -> list[AccountRepair]:
    """Run the repair for every account with unmarked trades or orders (or just `username`)."""
    users = UserProfile.objects.all()
    if username:
        users = users.filter(username=username)
    else:
        with_legacy = set(Trade.objects.filter(settled_amount__isnull=True).values_list('user_id', flat=True))
        with_legacy |= set(LimitOrder.objects.filter(
            status='PENDING', trade_type='BUY', reserved_amount__isnull=True).values_list('user_id', flat=True))
        users = users.filter(pk__in=with_legacy)
    return [repair_account(user_id, apply=apply) for user_id in users.order_by('username').values_list('pk', flat=True)]
