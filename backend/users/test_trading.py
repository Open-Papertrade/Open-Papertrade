"""
Tests for the core trading code: people's market and limit orders, copy
trading, price alerts, the background jobs, portfolio valuation and the
leaderboard, and market hours.

Market data is faked (FakeStockService) and market hours are controlled by
the test, except in MarketCalendarTests, which checks the real exchange
calendars on known dates.
"""
from datetime import datetime, timedelta
from decimal import Decimal
from io import StringIO
from types import SimpleNamespace
from unittest import mock
from zoneinfo import ZoneInfo

from django.core.management import call_command
from django.test import SimpleTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from . import jobs
from .market_hours import is_market_open
from .models import (
    BenchmarkRun, CopyRelationship, CopyTrade, Friendship, Holding, LimitOrder, PortfolioSnapshot,
    PriceAlert, Trade, UserProfile, UserSettings,
)
from . import fx
from .coaching.money import format_money
from .coaching.patterns import detect_patterns
from .copy_trading_service import _calculate_copy_shares
from .repair import repair_account
from .stats import trade_stats
from .test_agent_api import AgentAPITestCase, ny, weekday
from .trading import _quote_from_result
from .valuation import value_account

D = Decimal


# The fixed rates the currency tests use, presented as coming from a live source.
TRUSTED_RATES = {'source': 'test', 'label': 'Test rates', 'asOf': None, 'trusted': True}


class PeopleTestCase(AgentAPITestCase):
    """People (not agents) trading through the web app's endpoints."""

    def person(self, username: str, cash: int = 100000):
        user = UserProfile.objects.create(
            username=username, email=f'{username}@example.com', name=username.title(),
            buying_power=D(cash), initial_balance=D(cash),
        )
        client = APIClient()
        client.force_authenticate(user)
        return user, client

    def market_order(self, client, side, symbol, shares, **extra):
        return client.post('/api/users/trades/execute/',
                           {'symbol': symbol, 'type': side, 'shares': shares, **extra}, format='json')

    def limit(self, client, side, symbol, shares, limit_price):
        return client.post('/api/users/orders/', {'symbol': symbol, 'type': side, 'shares': shares,
                                                  'limitPrice': limit_price}, format='json')

    def cash(self, user) -> Decimal:
        user.refresh_from_db(fields=['buying_power'])
        return user.buying_power

    def held(self, user, symbol) -> Decimal:
        holding = Holding.objects.filter(user=user, symbol=symbol).first()
        return holding.shares if holding else D('0')


class MarketOrderTests(PeopleTestCase):
    def setUp(self):
        super().setUp()
        self.casey, self.client_ = self.person('casey')

    def test_fills_at_the_server_price_not_the_clients(self):
        response = self.market_order(self.client_, 'BUY', 'AAPL', 10, price=1, currency='JPY')
        self.assertEqual(response.status_code, 201, response.content)
        trade = response.json()['trade']
        self.assertEqual((trade['price'], trade['total'], trade['currency']), (150.0, 1500.0, 'USD'))
        self.assertEqual(response.json()['buyingPower'], 98500.0)
        self.assertEqual(self.cash(self.casey), D('98500.00'))
        holding = Holding.objects.get(user=self.casey, symbol='AAPL')
        self.assertEqual((holding.shares, holding.avg_cost), (D('10'), D('150')))

    def test_sell_is_credited_at_the_server_price(self):
        self.market_order(self.client_, 'BUY', 'AAPL', 10)
        self.market.prices['AAPL'] = 160.0
        response = self.market_order(self.client_, 'SELL', 'AAPL', 4, price=9999)
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()['trade']['price'], 160.0)
        self.assertEqual(self.cash(self.casey), D('99140.00'))
        self.assertEqual(self.held(self.casey, 'AAPL'), D('6'))

    def test_records_the_quotes_currency(self):
        response = self.market_order(self.client_, 'BUY', 'SAP.DE', 1, currency='USD')
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()['trade']['currency'], 'EUR')

    def test_refused_orders_change_nothing(self):
        self.market.market_open = False
        response = self.market_order(self.client_, 'BUY', 'AAPL', 1)
        self.assertEqual(response.status_code, 400)
        self.assertTrue(response.json()['marketClosed'])
        self.market.market_open = True

        for body, error in (
            (('BUY', 'AAPL', 'abc'), 'Invalid trade parameters'),
            (('BUY', 'AAPL', -1), 'Invalid trade parameters'),
            (('BUY', 'NOPE', 1), 'No live price for NOPE'),
            (('BUY', 'AAPL', 1000), 'Insufficient buying power'),
            (('SELL', 'MSFT', 1), 'No holdings for MSFT'),
        ):
            response = self.market_order(self.client_, *body)
            self.assertEqual(response.status_code, 400, body)
            self.assertIn(error, response.json()['error'])
        self.assertEqual(self.cash(self.casey), D('100000.00'))

        self.market_order(self.client_, 'BUY', 'AAPL', 1)
        response = self.market_order(self.client_, 'SELL', 'AAPL', 2)
        self.assertEqual(response.json()['error'], 'Insufficient shares')
        self.assertEqual(self.held(self.casey, 'AAPL'), D('1'))


class LimitOrderTests(PeopleTestCase):
    def setUp(self):
        super().setUp()
        self.casey, self.client_ = self.person('casey')

    def order(self, response) -> LimitOrder:
        self.assertEqual(response.status_code, 201, response.content)
        return LimitOrder.objects.get(pk=response.json()['order']['id'])

    def fill(self, order, **body):
        return self.client_.post(f'/api/users/orders/{order.pk}/fill/', body, format='json')

    def test_buy_order_sets_cash_aside_and_cancel_releases_it(self):
        order = self.order(self.limit(self.client_, 'BUY', 'AAPL', 10, 140))
        self.assertEqual(order.currency, 'USD')
        self.assertEqual(self.cash(self.casey), D('98600.00'))
        response = self.client_.delete(f'/api/users/orders/{order.pk}/cancel/')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(self.cash(self.casey), D('100000.00'))
        self.assertEqual(self.client_.delete(f'/api/users/orders/{order.pk}/cancel/').status_code, 404)
        self.assertEqual(self.cash(self.casey), D('100000.00'))

    def test_fill_checks_the_live_price_not_the_clients(self):
        order = self.order(self.limit(self.client_, 'BUY', 'AAPL', 10, 140))
        response = self.fill(order, currentPrice=1)          # live price is 150, above the limit
        self.assertEqual(response.status_code, 409, response.content)
        order.refresh_from_db()
        self.assertEqual(order.status, 'PENDING')

        self.market.prices['AAPL'] = 135.0
        response = self.fill(order, currentPrice=140)
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()['trade']['price'], 135.0)
        self.assertEqual(self.cash(self.casey), D('98650.00'))     # the $50 below the limit comes back
        holding = Holding.objects.get(user=self.casey, symbol='AAPL')
        self.assertEqual((holding.shares, holding.avg_cost), (D('10'), D('135')))
        order.refresh_from_db()
        self.assertEqual(order.status, 'FILLED')
        self.assertEqual(self.fill(order).status_code, 404)

    def test_nothing_fills_while_the_market_is_closed(self):
        order = self.order(self.limit(self.client_, 'BUY', 'AAPL', 10, 140))
        self.market.prices['AAPL'] = 135.0
        self.market.market_open = False
        response = self.fill(order)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()['status'], 'waiting')
        self.assertEqual(jobs.fill_limit_orders(), {})
        order.refresh_from_db()
        self.assertEqual(order.status, 'PENDING')

    def test_sell_order_is_cancelled_when_its_shares_are_gone(self):
        self.market_order(self.client_, 'BUY', 'AAPL', 5)
        order = self.order(self.limit(self.client_, 'SELL', 'AAPL', 5, 160))
        self.market_order(self.client_, 'SELL', 'AAPL', 5)
        self.market.prices['AAPL'] = 165.0
        response = self.fill(order)
        self.assertEqual(response.json()['status'], 'cancelled')
        order.refresh_from_db()
        self.assertEqual(order.status, 'CANCELLED')

    def test_invalid_orders(self):
        for args, error in ((('BUY', 'AAPL', 1, 'x'), 'Invalid order parameters'),
                            (('BUY', 'NOPE', 1, 10), 'No price found for NOPE'),
                            (('BUY', 'RELIANCE.NS', 1, 10), 'not available in the US market'),
                            (('BUY', 'AAPL', 1000, 140), 'Insufficient buying power'),
                            (('SELL', 'AAPL', 1, 200), 'No holdings for AAPL')):
            response = self.limit(self.client_, *args)
            self.assertEqual(response.status_code, 400, args)
            self.assertIn(error, response.json()['error'])
        self.assertEqual(self.cash(self.casey), D('100000.00'))

    def test_worker_fills_reached_orders_and_expires_old_ones(self):
        reached = self.order(self.limit(self.client_, 'BUY', 'AAPL', 10, 140))
        expired = self.order(self.limit(self.client_, 'BUY', 'MSFT', 1, 300))
        waiting = self.order(self.limit(self.client_, 'BUY', 'TSLA', 1, 200))
        LimitOrder.objects.filter(pk=expired.pk).update(expires_at=timezone.now() - timedelta(minutes=1))
        self.market.prices['AAPL'] = 139.0

        self.assertEqual(jobs.fill_limit_orders(), {'filled': 1, 'expired': 1})
        statuses = dict(LimitOrder.objects.values_list('symbol', 'status'))
        self.assertEqual(statuses, {'AAPL': 'FILLED', 'MSFT': 'EXPIRED', 'TSLA': 'PENDING'})
        # 100,000 - 1,390 (AAPL at 139) - 200 (TSLA still reserved); MSFT's 300 came back.
        self.assertEqual(self.cash(self.casey), D('98410.00'))
        self.assertEqual(jobs.fill_limit_orders(), {})
        waiting.refresh_from_db()
        self.assertEqual(waiting.status, 'PENDING')
        reached.refresh_from_db()
        self.assertIsNotNone(reached.filled_at)


class CopyTradingTests(PeopleTestCase):
    def setUp(self):
        super().setUp()
        self.lee, self.lee_client = self.person('lee')
        self.cam, self.cam_client = self.person('cam')

    def start_copy(self, funds=10000, delay='NONE', client=None) -> CopyRelationship:
        response = (client or self.cam_client).post(
            '/api/users/copy-trading/copy/lee/',
            {'allocatedFunds': funds, 'tradeDelay': delay, 'proportionalSizing': False}, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        return CopyRelationship.objects.get(pk=response.json()['relationship']['id'])

    def stop_copy(self, rel):
        return self.cam_client.delete(f'/api/users/copy-trading/stop/{rel.pk}/')

    def pot(self, rel) -> Decimal:
        rel.refresh_from_db()
        return rel.remaining_funds

    def test_copies_are_paid_from_the_allocation_only(self):
        rel = self.start_copy(10000)
        self.assertEqual(self.cash(self.cam), D('90000.00'))
        self.assertEqual(self.pot(rel), D('10000.00'))

        self.market_order(self.lee_client, 'BUY', 'AAPL', 10)
        self.assertEqual(self.held(self.cam, 'AAPL'), D('10'))
        self.assertEqual(self.pot(rel), D('8500.00'))
        self.assertEqual(self.cash(self.cam), D('90000.00'))     # not charged a second time

        self.market.prices['AAPL'] = 160.0
        self.market_order(self.lee_client, 'SELL', 'AAPL', 10)
        self.assertEqual(self.held(self.cam, 'AAPL'), D('0'))
        self.assertEqual(self.pot(rel), D('10100.00'))
        self.assertEqual(self.cash(self.cam), D('90000.00'))

        response = self.stop_copy(rel)
        self.assertEqual(response.json()['fundsReturned'], 10100.0)
        self.assertEqual(self.cash(self.cam), D('100100.00'))
        self.assertEqual(self.pot(rel), D('0'))
        self.assertEqual(self.stop_copy(rel).status_code, 400)  # stopping twice pays nothing more
        self.assertEqual(self.cash(self.cam), D('100100.00'))

    def test_copying_at_the_same_price_keeps_net_worth(self):
        self.start_copy(10000)
        self.market_order(self.lee_client, 'BUY', 'AAPL', 10)
        self.cam.refresh_from_db()
        valuation = value_account(self.cam)
        self.assertEqual((valuation.cash, valuation.allocated, valuation.holdings_value),
                         (D('90000.00'), D('8500.00'), D('1500.00')))
        self.assertEqual(valuation.total, D('100000.00'))
        self.assertEqual(valuation.return_pct, 0.0)

    def test_a_copied_sell_of_own_shares_creates_no_money(self):
        self.market_order(self.lee_client, 'BUY', 'AAPL', 5)      # before Cam copies Lee
        self.market_order(self.cam_client, 'BUY', 'AAPL', 5)      # Cam's own shares
        rel = self.start_copy(10000)
        self.market_order(self.lee_client, 'SELL', 'AAPL', 5)     # copied: sells Cam's own 5
        self.assertEqual(self.held(self.cam, 'AAPL'), D('0'))
        self.assertEqual(self.pot(rel), D('10750.00'))
        self.stop_copy(rel)
        self.assertEqual(self.cash(self.cam), D('100000.00'))   # what Cam started with, no more

    def test_restarting_a_paused_copy_returns_its_allocation_first(self):
        rel = self.start_copy(10000)
        self.cam_client.patch(f'/api/users/copy-trading/copy/{rel.pk}/', {'status': 'PAUSED'}, format='json')
        self.start_copy(5000)
        self.assertEqual(self.cash(self.cam), D('95000.00'))
        self.assertEqual(self.pot(rel), D('5000.00'))

    def test_a_delayed_copy_fills_at_the_live_price_when_due(self):
        rel = self.start_copy(10000, delay='1H')
        self.market_order(self.lee_client, 'BUY', 'AAPL', 10)
        copy = CopyTrade.objects.get(copy_relationship=rel)
        self.assertEqual(copy.status, CopyTrade.PENDING)
        self.assertEqual(jobs.process_copy_trades(), {})                 # not due yet

        CopyTrade.objects.filter(pk=copy.pk).update(scheduled_at=timezone.now() - timedelta(minutes=1))
        self.market.prices['AAPL'] = 155.0
        self.market.market_open = False
        self.assertEqual(jobs.process_copy_trades(), {})                 # waits for the market
        self.market.market_open = True
        self.assertEqual(jobs.process_copy_trades(), {'processed': 1})
        copy.refresh_from_db()
        self.assertEqual((copy.status, copy.copy_price), (CopyTrade.EXECUTED, D('155')))
        self.assertEqual(Holding.objects.get(user=self.cam, symbol='AAPL').avg_cost, D('155'))
        self.assertEqual(self.pot(rel), D('8450.00'))
        self.assertEqual(jobs.process_copy_trades(), {})

    def test_mirroring_buys_at_todays_prices(self):
        self.market_order(self.lee_client, 'BUY', 'AAPL', 10)       # cost 150
        self.market_order(self.lee_client, 'BUY', 'MSFT', 10)       # cost 400
        self.market.prices['AAPL'] = 300.0                    # now worth 3,000 against MSFT's 4,000
        response = self.cam_client.post('/api/users/copy-trading/mirror/lee/',
                                        {'allocatedFunds': 7000}, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        trades = {t['symbol']: (t['shares'], t['price']) for t in response.json()['trades']}
        self.assertEqual(trades, {'AAPL': (10.0, 300.0), 'MSFT': (10.0, 400.0)})
        self.assertEqual(self.cash(self.cam), D('93000.00'))
        rel = CopyRelationship.objects.get(copier=self.cam)
        self.assertEqual(self.pot(rel), D('0.00'))

    def test_mirroring_is_refused_when_nothing_can_be_bought(self):
        self.market_order(self.lee_client, 'BUY', 'AAPL', 10)
        self.market.market_open = False
        response = self.cam_client.post('/api/users/copy-trading/mirror/lee/',
                                        {'allocatedFunds': 7000}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertIn("can be bought right now", response.json()['error'])
        self.assertEqual(self.cash(self.cam), D('100000.00'))
        self.assertFalse(CopyRelationship.objects.exists())


class PriceAlertTests(PeopleTestCase):
    def setUp(self):
        super().setUp()
        self.casey, self.client_ = self.person('casey')
        email_patch = mock.patch('users.jobs.send_price_alert_email', return_value=(True, None))
        self.send_email = email_patch.start()
        self.addCleanup(email_patch.stop)

    def alert(self, condition, target) -> PriceAlert:
        response = self.client_.post('/api/users/alerts/', {'symbol': 'aapl', 'condition': condition,
                                                            'targetPrice': target}, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        return PriceAlert.objects.get(pk=response.json()['id'])

    def test_an_alert_triggers_once_turns_off_and_emails(self):
        alert = self.alert('above', 160)
        self.assertEqual(jobs.check_price_alerts(), {})
        self.market.prices['AAPL'] = 161.0
        self.assertEqual(jobs.check_price_alerts(), {'triggered': 1, 'emailed': 1})
        alert.refresh_from_db()
        self.assertEqual((alert.triggered, alert.enabled, alert.triggered_price), (True, False, D('161')))
        self.assertIsNotNone(alert.triggered_at)
        self.send_email.assert_called_once()
        self.assertEqual(jobs.check_price_alerts(), {})
        self.assertEqual(self.client_.get('/api/users/alerts/').json()[0]['triggeredPrice'], 161.0)

    def test_no_email_when_price_alert_notifications_are_off(self):
        UserSettings.objects.update_or_create(user=self.casey, defaults={'notify_price_alerts': False})
        alert = self.alert('below', 140)
        self.market.prices['AAPL'] = 139.0
        self.assertEqual(jobs.check_price_alerts(), {'triggered': 1})
        self.send_email.assert_not_called()
        alert.refresh_from_db()
        self.assertTrue(alert.triggered)

    def test_turning_an_alert_back_on_rearms_it(self):
        alert = self.alert('above', 160)
        self.market.prices['AAPL'] = 161.0
        jobs.check_price_alerts()
        response = self.client_.patch(f'/api/users/alerts/?id={alert.pk}', {'enabled': True}, format='json')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual((response.json()['enabled'], response.json()['triggered']), (True, False))
        self.assertEqual(jobs.check_price_alerts(), {'triggered': 1, 'emailed': 1})

    def test_invalid_alerts_and_toggles(self):
        response = self.client_.post('/api/users/alerts/', {'symbol': 'AAPL', 'condition': 'above',
                                                            'targetPrice': 'lots'}, format='json')
        self.assertEqual(response.status_code, 400)
        response = self.client_.post('/api/users/alerts/', {'symbol': 'AAPL', 'condition': 'sideways',
                                                            'targetPrice': 10}, format='json')
        self.assertEqual(response.status_code, 400)
        alert = self.alert('above', 160)
        self.assertEqual(self.client_.patch('/api/users/alerts/?id=junk', {'enabled': False},
                                            format='json').status_code, 404)
        self.assertEqual(self.client_.patch(f'/api/users/alerts/?id={alert.pk}', {'enabled': 'yes'},
                                            format='json').status_code, 400)
        self.assertEqual(self.client_.delete('/api/users/alerts/?id=junk').status_code, 404)


class ValuationAndLeaderboardTests(PeopleTestCase):
    def leaderboard(self) -> dict:
        response = self.anon.get('/api/users/leaderboard/')
        self.assertEqual(response.status_code, 200, response.content)
        return {e['username']: e for e in response.json()['leaderboard']}

    def test_unrealized_gains_count(self):
        casey, client = self.person('casey')
        self.market_order(client, 'BUY', 'AAPL', 100)
        self.market.prices['AAPL'] = 300.0
        # 85,000 cash + 30,000 of AAPL on 100,000 given: +15%. (At cost, it would read 0%.)
        self.assertEqual(self.leaderboard()['casey']['portfolioReturn'], 15.0)

    def test_transfers_between_friends_are_not_gains(self):
        casey, casey_client = self.person('casey')
        dana, dana_client = self.person('dana')
        Friendship.objects.create(from_user=casey, to_user=dana, status='accepted')
        self.market_order(casey_client, 'BUY', 'AAPL', 1)
        response = dana_client.post('/api/users/transfer/', {'to_username': 'casey', 'amount': 50000},
                                    format='json')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(self.cash(casey), D('149850.00'))
        self.assertEqual(self.leaderboard()['casey']['portfolioReturn'], 0.0)

    def test_money_set_aside_still_counts(self):
        cam, cam_client = self.person('cam')
        self.person('lee')
        cam_client.post('/api/users/copy-trading/copy/lee/', {'allocatedFunds': 10000}, format='json')
        self.limit(cam_client, 'BUY', 'AAPL', 10, 140)
        self.market_order(cam_client, 'BUY', 'MSFT', 1)
        self.assertEqual(self.leaderboard()['cam']['portfolioReturn'], 0.0)

    def test_realized_profit_and_win_rate(self):
        start = timezone.now()

        def t(minutes, side, shares, price):
            return SimpleNamespace(executed_at=start + timedelta(minutes=minutes), trade_type=side,
                                   symbol='AAPL', shares=D(shares), price=D(price))

        stats = trade_stats([t(3, 'SELL', 5, 180), t(0, 'BUY', 10, 100), t(1, 'BUY', 10, 200),
                             t(4, 'SELL', 5, 140)])
        # Both sells are measured against the average of every buy before them, 150.
        self.assertEqual(stats, {'realizedProfit': 100.0, 'realizedProfitCurrency': 'USD',
                                 'totalTrades': 4, 'closedTrades': 2, 'winRate': 50.0})

    def test_snapshots_are_taken_once_a_day_after_the_close(self):
        casey, client = self.person('casey')
        self.person('idle')                                  # never traded: no snapshot
        agent_client, _ = self.register('snapshot-model')
        response = agent_client.post('/api/users/agents/me/trades/',      # agents get no snapshot either
                                     {'symbol': 'BTC-USD', 'side': 'BUY', 'quantity': 0.01}, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        self.market_order(client, 'BUY', 'AAPL', 10)
        self.market.prices['AAPL'] = 160.0

        self.assertEqual(jobs.take_portfolio_snapshots(now=ny(weekday(0), 15)), {})
        result = jobs.take_portfolio_snapshots(now=ny(weekday(0), 17))
        self.assertEqual(result, {'snapshots': 1, 'date': weekday(0).isoformat()})
        snapshot = PortfolioSnapshot.objects.get()
        self.assertEqual((snapshot.user, snapshot.date), (casey, weekday(0)))
        self.assertEqual((snapshot.cash, snapshot.holdings_value, snapshot.total_value, snapshot.contributed),
                         (D('98500.00'), D('1600.00'), D('100100.00'), D('100000.00')))
        self.assertEqual(snapshot.to_dict()['returnPct'], 0.1)

        self.assertEqual(jobs.take_portfolio_snapshots(now=ny(weekday(0), 23)), {})
        jobs.take_portfolio_snapshots(now=ny(weekday(1), 17))
        self.assertEqual(PortfolioSnapshot.objects.filter(user=casey).count(), 2)


class CoachingCurrencyTests(PeopleTestCase):
    """The coach adds up positions held in different currencies in the account's currency."""

    def setUp(self):
        super().setUp()
        patcher = mock.patch('stocks.services.CurrencyExchangeService.get_rates',
                             return_value={'USD': 1.0, 'INR': 80.0})
        patcher.start()
        self.addCleanup(patcher.stop)
        trusted = mock.patch('stocks.services.CurrencyExchangeService.get_rate_info', return_value=TRUSTED_RATES)
        trusted.start()
        self.addCleanup(trusted.stop)
        self.market.prices.update({'RELIANCE.NS': 1335.6, 'AMD': 416.69, 'NVDA': 125.0})
        self.market.currencies.update({'RELIANCE.NS': 'INR'})
        self.casey, self.client_ = self.person('casey')
        UserSettings.objects.create(user=self.casey, currency='USD', market='IN')
        for symbol, shares, price, currency in [('RELIANCE.NS', 5, '1335.6', 'INR'), ('AMD', 10, '416.69', 'USD'),
                                                ('NVDA', 33, '125', 'USD')]:
            total = D(shares) * D(price)
            Holding.objects.create(user=self.casey, symbol=symbol, name=symbol, shares=D(shares),
                                   avg_cost=D(price), currency=currency)
            Trade.objects.create(user=self.casey, symbol=symbol, name=symbol, trade_type='BUY',
                                 shares=D(shares), price=D(price), total=total, currency=currency)

    def dashboard(self) -> dict:
        response = self.client_.get('/api/users/coaching/dashboard/')
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def test_concentration_converts_rupees_before_comparing(self):
        portfolio = self.dashboard()['portfolio']
        # 6,678 rupees is 83.48 dollars: about 1% of 8,375.38, not 44% of the raw numbers added up.
        self.assertEqual(portfolio['concentration']['breakdown'],
                         {'RELIANCE.NS': 1.0, 'AMD': 49.8, 'NVDA': 49.3})
        self.assertEqual(portfolio['concentration']['topHolding'], 'AMD')
        # Trade sizes too: (83.48 + 4,166.90 + 4,125.00) / 3.
        self.assertEqual(portfolio['summary']['avgTradeSize'], 2791.79)

    def test_no_false_concentration_warning(self):
        Holding.objects.filter(symbol='NVDA').update(shares=D('1'))
        data = self.dashboard()
        evidence = [e for p in data['patterns'] if p['id'] == 'concentration_risk' for e in p['examples']]
        # AMD is the concentrated position: 4,166.90 of 4,375.38. Added up raw, Reliance would be named, at 61%.
        self.assertEqual(evidence, ['AMD is 95% of your portfolio'])

    def test_in_a_rupee_account_dollar_positions_are_converted_up(self):
        UserSettings.objects.filter(user=self.casey).update(currency='INR')
        breakdown = self.dashboard()['portfolio']['concentration']['breakdown']
        self.assertEqual(breakdown, {'RELIANCE.NS': 1.0, 'AMD': 49.8, 'NVDA': 49.3})


class CurrencyTestCase(PeopleTestCase):
    """Accounts and stocks in different currencies, at fixed rates: 80 rupees or 0.8 euros to the dollar."""

    def setUp(self):
        super().setUp()
        self.rates = {'USD': 1.0, 'INR': 80.0, 'EUR': 0.8}
        patcher = mock.patch('stocks.services.CurrencyExchangeService.get_rates', return_value=self.rates)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.rate_info = dict(TRUSTED_RATES)
        trusted = mock.patch('stocks.services.CurrencyExchangeService.get_rate_info',
                             side_effect=lambda: self.rate_info)
        trusted.start()
        self.addCleanup(trusted.stop)
        self.market.prices.update({'RELIANCE.NS': 1335.6, 'AMD': 416.69})
        self.market.currencies.update({'RELIANCE.NS': 'INR'})
        # Sam holds dollars and trades Indian stocks; Ravi holds rupees and trades US stocks.
        self.sam, self.sam_client = self.account('sam', 'USD', 'IN', 100000)
        self.ravi, self.ravi_client = self.account('ravi', 'INR', 'US', 100000)

    def account(self, username, currency, market, cash):
        user, client = self.person(username, cash)
        UserSettings.objects.create(user=user, currency=currency, market=market)
        return user, client

    def befriend(self, one, other):
        Friendship.objects.create(from_user=one, to_user=other, status='accepted')


class CrossCurrencyTradeTests(CurrencyTestCase):
    def test_a_buy_in_another_currency_costs_the_converted_amount(self):
        response = self.market_order(self.sam_client, 'BUY', 'RELIANCE.NS', 5)
        self.assertEqual(response.status_code, 201, response.content)
        # 5 x 1,335.60 = 6,678 rupees = 83.475 dollars, rounded up to the cent. Not 6,678 dollars.
        self.assertEqual(self.cash(self.sam), D('99916.52'))
        self.assertEqual(response.json()['buyingPower'], 99916.52)
        trade = response.json()['trade']
        self.assertEqual((trade['total'], trade['currency']), (6678.0, 'INR'))
        self.assertEqual((trade['settledAmount'], trade['settledCurrency']), (83.48, 'USD'))
        holding = Holding.objects.get(user=self.sam, symbol='RELIANCE.NS')
        self.assertEqual((holding.avg_cost, holding.currency), (D('1335.6'), 'INR'))

    def test_a_sell_in_another_currency_pays_the_converted_proceeds(self):
        self.market_order(self.sam_client, 'BUY', 'RELIANCE.NS', 5)
        self.market.prices['RELIANCE.NS'] = 1401.0
        response = self.market_order(self.sam_client, 'SELL', 'RELIANCE.NS', 5)
        self.assertEqual(response.status_code, 201, response.content)
        # 7,005 rupees = 87.5625 dollars, rounded down: 99,916.52 + 87.56.
        self.assertEqual(self.cash(self.sam), D('100004.08'))
        self.assertEqual(response.json()['trade']['settledAmount'], 87.56)

    def test_a_rupee_account_pays_rupees_for_a_dollar_stock(self):
        response = self.market_order(self.ravi_client, 'BUY', 'AAPL', 5)      # 750 dollars
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(self.cash(self.ravi), D('40000.00'))

        response = self.market_order(self.ravi_client, 'BUY', 'AAPL', 4)      # 48,000 rupees, 40,000 left
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(response.json(), {
            'error': 'Insufficient buying power', 'code': 'insufficient_buying_power',
            'cost': 48000.0, 'buyingPower': 40000.0, 'currency': 'INR',
        })
        self.assertEqual(self.cash(self.ravi), D('40000.00'))
        self.assertEqual(self.held(self.ravi, 'AAPL'), D('5'))

    def test_a_same_currency_trade_is_not_converted(self):
        response = self.market_order(self.sam_client, 'BUY', 'BTC-USD', 1)
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(self.cash(self.sam), D('10000.00'))
        self.assertEqual(response.json()['trade']['settledAmount'], 90000.0)

    def test_a_currency_without_a_rate_is_refused(self):
        self.market.prices['ODD-USD'] = 10.0
        self.market.currencies['ODD-USD'] = 'XXX'
        response = self.market_order(self.sam_client, 'BUY', 'ODD-USD', 5)
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(response.json()['code'], 'unsupported_currency')
        self.assertIn('no exchange rate', response.json()['error'])
        self.assertEqual(self.cash(self.sam), D('100000.00'))
        self.assertFalse(Trade.objects.filter(user=self.sam).exists())

    def test_an_index_cannot_be_bought(self):
        self.market.prices['BSESN'] = 80000.0
        self.market.currencies['BSESN'] = 'INR'
        self.market.asset_types['BSESN'] = 'INDEX'
        for response in (self.market_order(self.ravi_client, 'BUY', 'BSESN', 1),
                         self.limit(self.ravi_client, 'BUY', 'BSESN', 1, 70000)):
            self.assertEqual(response.status_code, 400, response.content)
            self.assertIn('market index', response.json()['error'])
        self.assertEqual(self.cash(self.ravi), D('100000.00'))
        self.assertFalse(LimitOrder.objects.exists())

    def test_prices_quoted_in_pence_become_pounds(self):
        quote = SimpleNamespace(price=150.0, currency='GBp', name='Shop plc')
        result = _quote_from_result('SHOP.L', SimpleNamespace(success=True, quote=quote))
        self.assertEqual((result.price, result.currency), (D('1.5'), 'GBP'))


class CrossCurrencyLimitOrderTests(CurrencyTestCase):
    def test_a_limit_buy_sets_aside_the_converted_cost(self):
        response = self.limit(self.sam_client, 'BUY', 'RELIANCE.NS', 5, 1300)
        self.assertEqual(response.status_code, 201, response.content)
        order = LimitOrder.objects.get(pk=response.json()['order']['id'])
        # 6,500 rupees = 81.25 dollars.
        self.assertEqual(order.reserved_amount, D('81.25'))
        self.assertEqual(self.cash(self.sam), D('99918.75'))
        self.assertEqual(value_account(self.sam).total, D('100000.00'))

        self.assertEqual(self.sam_client.delete(f'/api/users/orders/{order.pk}/cancel/').status_code, 200)
        self.assertEqual(self.cash(self.sam), D('100000.00'))

    def test_a_fill_charges_the_real_cost_at_that_moments_rate(self):
        self.limit(self.sam_client, 'BUY', 'RELIANCE.NS', 5, 1300)
        self.market.prices['RELIANCE.NS'] = 1290.0
        self.rates['INR'] = 86.0                              # the rupee has weakened since the order
        self.assertEqual(jobs.fill_limit_orders(), {'filled': 1})
        # 6,450 rupees at 86 = 75.00 dollars. The 81.25 set aside came back.
        self.assertEqual(self.cash(self.sam), D('99925.00'))
        trade = Trade.objects.get(user=self.sam)
        self.assertEqual((trade.total, trade.settled_amount), (D('6450.00'), D('75.00')))

    def test_an_order_the_rate_made_unaffordable_is_cancelled_and_refunded(self):
        response = self.limit(self.ravi_client, 'BUY', 'AAPL', 8, 150)       # 1,200 dollars = 96,000 rupees
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(self.cash(self.ravi), D('4000.00'))
        self.rates['INR'] = 90.0                                              # now 108,000 rupees
        jobs.fill_limit_orders()
        self.assertEqual(LimitOrder.objects.get(user=self.ravi).status, 'CANCELLED')
        self.assertEqual(self.cash(self.ravi), D('100000.00'))
        self.assertEqual(self.held(self.ravi, 'AAPL'), D('0'))


class AccountCurrencyTests(CurrencyTestCase):
    def switch(self, client, currency):
        return client.post('/api/users/currency/', {'currency': currency}, format='json')

    def test_switching_currency_converts_the_cash(self):
        self.market_order(self.sam_client, 'BUY', 'BTC-USD', 0.05)             # 4,500 dollars
        order_id = self.limit(self.sam_client, 'BUY', 'RELIANCE.NS', 5, 1300).json()['order']['id']
        before = value_account(UserProfile.objects.get(pk=self.sam.pk))
        self.assertEqual((before.total, before.contributed), (D('100000.00'), D('100000.00')))

        response = self.switch(self.sam_client, 'INR')
        self.assertEqual(response.status_code, 200, response.content)
        self.sam.refresh_from_db()
        # (100,000 - 4,500 - 81.25) x 80, and the starting balance with it.
        self.assertEqual((self.sam.buying_power, self.sam.initial_balance), (D('7633500.00'), D('8000000.00')))
        self.assertEqual(response.json()['buyingPower'], 7633500.0)
        self.assertEqual(LimitOrder.objects.get(pk=order_id).reserved_amount, D('6500.00'))
        self.assertEqual(UserSettings.objects.get(user=self.sam).currency, 'INR')
        # Worth the same as before, in rupees; no gain or loss from switching.
        after = value_account(UserProfile.objects.get(pk=self.sam.pk))
        self.assertEqual((after.currency, after.total, after.contributed), ('INR', D('8000000.00'), D('8000000.00')))

        self.sam_client.delete(f'/api/users/orders/{order_id}/cancel/')
        self.assertEqual(self.cash(self.sam), D('7640000.00'))

    def test_the_settings_page_converts_too_and_switching_back_restores_it(self):
        response = self.sam_client.patch('/api/users/settings/', {'display': {'currency': 'INR'}}, format='json')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['display']['currency'], 'INR')
        self.assertEqual(self.cash(self.sam), D('8000000.00'))
        self.assertEqual(self.switch(self.sam_client, 'USD').status_code, 200)
        self.assertEqual(self.cash(self.sam), D('100000.00'))
        self.assertEqual(self.switch(self.sam_client, 'USD').status_code, 200)     # no change, no conversion
        self.assertEqual(self.cash(self.sam), D('100000.00'))

    def test_an_unknown_currency_changes_nothing(self):
        for response in (self.switch(self.sam_client, 'XXX'),
                         self.sam_client.patch('/api/users/settings/', {'display': {'currency': 'XXX'}}, format='json')):
            self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(self.cash(self.sam), D('100000.00'))
        self.assertEqual(UserSettings.objects.get(user=self.sam).currency, 'USD')

    def test_copy_allocations_are_converted_with_the_cash(self):
        lee, _ = self.account('lee', 'USD', 'US', 100000)
        response = self.sam_client.post('/api/users/copy-trading/copy/lee/',
                                        {'allocatedFunds': 10000, 'proportionalSizing': False}, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        self.switch(self.sam_client, 'INR')
        rel = CopyRelationship.objects.get(copier=self.sam)
        self.assertEqual((rel.allocated_funds, rel.remaining_funds), (D('800000.00'), D('800000.00')))
        self.assertEqual(self.cash(self.sam), D('7200000.00'))

    def test_a_transfer_is_converted_and_is_not_a_gain(self):
        self.befriend(self.sam, self.ravi)
        response = self.sam_client.post('/api/users/transfer/', {'to_username': 'ravi', 'amount': 1000},
                                        format='json')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual((self.cash(self.sam), self.cash(self.ravi)), (D('99000.00'), D('180000.00')))
        for user, contributed in ((self.sam, D('99000.00')), (self.ravi, D('180000.00'))):
            valuation = value_account(UserProfile.objects.get(pk=user.pk))
            self.assertEqual((valuation.contributed, valuation.return_pct), (contributed, 0.0))

        # The transfer still counts once Sam's account is in rupees.
        self.switch(self.sam_client, 'INR')
        valuation = value_account(UserProfile.objects.get(pk=self.sam.pk))
        self.assertEqual((valuation.total, valuation.contributed), (D('7920000.00'), D('7920000.00')))

    def test_a_transfer_needs_whole_cents_and_enough_cash(self):
        self.befriend(self.sam, self.ravi)
        for amount, error in ((0.001, 'two decimal places'), (100000.01, 'Insufficient'), ('abc', 'Invalid')):
            response = self.sam_client.post('/api/users/transfer/', {'to_username': 'ravi', 'amount': amount},
                                            format='json')
            self.assertEqual(response.status_code, 400, response.content)
            self.assertIn(error, response.json()['error'])
        self.assertEqual((self.cash(self.sam), self.cash(self.ravi)), (D('100000.00'), D('100000.00')))

    def test_a_reset_starts_the_account_over(self):
        self.befriend(self.sam, self.ravi)
        self.account('lee', 'USD', 'US', 100000)
        self.ravi_client.post('/api/users/transfer/', {'to_username': 'sam', 'amount': 80000}, format='json')
        self.sam_client.post('/api/users/copy-trading/copy/lee/',
                             {'allocatedFunds': 10000, 'proportionalSizing': False}, format='json')
        self.assertEqual(self.cash(self.sam), D('91000.00'))

        self.assertEqual(self.sam_client.post('/api/users/reset/').status_code, 200)
        rel = CopyRelationship.objects.get(copier=self.sam)
        self.assertEqual((rel.status, rel.remaining_funds), (CopyRelationship.STOPPED, D('0.00')))
        # Back to the starting balance, and measured against it: the old transfer no longer counts.
        valuation = value_account(UserProfile.objects.get(pk=self.sam.pk))
        self.assertEqual((valuation.total, valuation.contributed), (D('100000.00'), D('100000.00')))


class CrossCurrencyCopyTests(CurrencyTestCase):
    def setUp(self):
        super().setUp()
        # Sam (dollars) leads; Ravi (rupees) copies with 800,000 rupees, which is 10,000 dollars.
        self.ravi.buying_power = self.ravi.initial_balance = D('8000000')
        self.ravi.save()

    def copy_sam(self, **body) -> CopyRelationship:
        response = self.ravi_client.post('/api/users/copy-trading/copy/sam/',
                                         {'allocatedFunds': 800000, **body}, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        return CopyRelationship.objects.get(pk=response.json()['relationship']['id'])

    def test_a_copied_trade_is_paid_in_the_copiers_currency(self):
        rel = self.copy_sam(proportionalSizing=False)
        self.market_order(self.sam_client, 'BUY', 'RELIANCE.NS', 5)       # 6,678 rupees: no conversion for Ravi
        rel.refresh_from_db()
        self.assertEqual(rel.remaining_funds, D('793322.00'))
        self.market_order(self.sam_client, 'BUY', 'BTC-USD', 0.01)        # 900 dollars = 72,000 rupees
        rel.refresh_from_db()
        self.assertEqual(rel.remaining_funds, D('721322.00'))
        self.assertEqual(self.cash(self.ravi), D('7200000.00'))           # buying power untouched

    def test_proportional_sizing_compares_the_two_accounts_in_one_currency(self):
        rel = self.copy_sam(proportionalSizing=True, maxTradePercent=100)
        self.market_order(self.sam_client, 'BUY', 'BTC-USD', 0.5)
        source = Trade.objects.get(user=self.sam, symbol='BTC-USD')
        # Ravi's 10,000 dollars is a tenth of Sam's 100,000, so a tenth of 40 shares.
        source.shares, source.price, source.symbol = D('40'), D('150'), 'AAPL'
        self.assertEqual(_calculate_copy_shares(rel, source), D('4'))
        # Capped at a quarter of what's left in the allocation, in rupees: 4 x 12,000 against 37,500.
        rel.max_trade_percent, rel.remaining_funds = D('25'), D('150000')
        self.assertEqual(_calculate_copy_shares(rel, source), D('3'))

    def test_mirroring_weighs_holdings_by_value_not_by_raw_numbers(self):
        self.market_order(self.sam_client, 'BUY', 'RELIANCE.NS', 5)      # 83.475 dollars
        self.market_order(self.sam_client, 'BUY', 'BTC-USD', 0.02)       # 1,800 dollars
        response = self.ravi_client.post('/api/users/copy-trading/mirror/sam/', {'allocatedFunds': 800000},
                                         format='json')
        self.assertEqual(response.status_code, 201, response.content)
        # Reliance is 4.4% of Sam's holdings: 35,455 rupees buys 26 shares. Weighed raw it would be 79%.
        self.assertEqual(self.held(self.ravi, 'RELIANCE.NS'), D('26'))
        rel = CopyRelationship.objects.get(copier=self.ravi)
        self.assertEqual(rel.remaining_funds, D('800000') - D('26') * D('1335.6'))


class CrossCurrencyStatsTests(CurrencyTestCase):
    def test_realized_profit_is_reported_in_dollars(self):
        start = timezone.now()

        def t(minutes, side, symbol, price, currency):
            return SimpleNamespace(executed_at=start + timedelta(minutes=minutes), trade_type=side,
                                   symbol=symbol, shares=D(10), price=D(price), currency=currency)

        stats = trade_stats([t(0, 'BUY', 'RELIANCE.NS', 1000, 'INR'), t(1, 'SELL', 'RELIANCE.NS', 1800, 'INR'),
                             t(2, 'BUY', 'AAPL', 100, 'USD'), t(3, 'SELL', 'AAPL', 90, 'USD')])
        # 8,000 rupees of profit is 100 dollars; less the 100 dollars lost on AAPL.
        self.assertEqual(stats['realizedProfit'], 0.0)
        self.assertEqual(stats['winRate'], 50.0)

    def test_account_stats_are_in_the_accounts_currency(self):
        self.market_order(self.sam_client, 'BUY', 'RELIANCE.NS', 4)      # 5,342.40 rupees = 66.78 dollars
        self.market_order(self.sam_client, 'BUY', 'BTC-USD', 0.05)       # 4,500 dollars
        stats = self.sam_client.get('/api/users/stats/').json()
        self.assertEqual(stats['totalInvested'], 4566.78)                # not 5,342.40 + 4,500
        self.assertEqual((stats['totalTrades'], stats['holdingsCount']), (2, 2))

    def test_trade_history_pages(self):
        for shares in (0.01, 0.02, 0.03):
            self.assertEqual(self.market_order(self.sam_client, 'BUY', 'BTC-USD', shares).status_code, 201)
        page = lambda query: self.sam_client.get(f'/api/users/trades/{query}')  # noqa: E731
        self.assertEqual([t['shares'] for t in page('').json()], [0.03, 0.02, 0.01])
        self.assertEqual([t['shares'] for t in page('?limit=2').json()], [0.03, 0.02])
        self.assertEqual([t['shares'] for t in page('?limit=2&offset=2').json()], [0.01])
        self.assertEqual(page('?limit=abc').status_code, 400)

    def test_the_coach_writes_amounts_in_the_accounts_currency(self):
        self.assertEqual(format_money(6678, 'INR'), '₹6,678')
        self.assertEqual(format_money(-12.4, 'USD'), '-$12')
        now = timezone.now()
        trades = [{'symbol': 'AAPL', 'trade_type': 'BUY', 'shares': 1, 'price': total, 'total': total,
                   'executed_at': now - timedelta(days=day), 'fx': 80.0, 'currency': 'USD'}
                  for day, total in enumerate((1, 1, 1, 1, 1, 500))]
        sizes = [e for p in detect_patterns(trades, [], 0, 'INR') if p['id'] == 'size_inconsistency'
                 for e in p['examples']]
        self.assertEqual(len(sizes), 1)
        self.assertTrue(sizes[0].startswith('Trades range from ₹80 to ₹40,000'), sizes)


class RepairTests(CurrencyTestCase):
    """Trades made before conversion existed moved their raw total, whatever the currency."""

    def legacy_trade(self, user, side, symbol, shares, price, currency) -> Trade:
        total = (D(shares) * D(price)).quantize(D('0.01'))
        user.buying_power += -total if side == 'BUY' else total
        user.save()
        if side == 'BUY':
            Holding.objects.create(user=user, symbol=symbol, name=symbol, shares=D(shares),
                                   avg_cost=D(price), currency=currency)
        return Trade.objects.create(user=user, symbol=symbol, name=symbol, trade_type=side,
                                    shares=D(shares), price=D(price), total=total, currency=currency)

    def setUp(self):
        super().setUp()
        self.reliance = self.legacy_trade(self.sam, 'BUY', 'RELIANCE.NS', 5, '1335.6', 'INR')
        self.amd = self.legacy_trade(self.sam, 'BUY', 'AMD', 10, '416.69', 'USD')
        self.assertEqual(self.cash(self.sam), D('89155.10'))        # charged 6,678 dollars for the rupee trade

    def test_a_dry_run_reports_and_changes_nothing(self):
        report = repair_account(self.sam.pk, apply=False)
        self.assertEqual((report.buying_power_change, report.trades_marked), (D('6594.52'), 2))
        self.assertEqual(self.cash(self.sam), D('89155.10'))
        self.assertFalse(Trade.objects.filter(settled_amount__isnull=False).exists())

        out = StringIO()
        call_command('repair_currency_charges', stdout=out)
        self.assertIn('buying power 89155.10 -> 95749.62', out.getvalue())
        self.assertIn('Nothing was changed', out.getvalue())
        self.assertEqual(self.cash(self.sam), D('89155.10'))

    def test_applying_refunds_the_overcharge_once(self):
        out = StringIO()
        call_command('repair_currency_charges', '--apply', stdout=out)
        # 6,678 dollars charged, 83.48 owed: 6,594.52 comes back.
        self.assertEqual(self.cash(self.sam), D('95749.62'))
        self.assertEqual(value_account(UserProfile.objects.get(pk=self.sam.pk)).total, D('100000.00'))
        self.reliance.refresh_from_db()
        self.amd.refresh_from_db()
        self.assertEqual((self.reliance.settled_amount, self.reliance.settled_currency), (D('83.48'), 'USD'))
        self.assertEqual(self.amd.settled_amount, D('4166.90'))

        call_command('repair_currency_charges', '--apply', stdout=out)
        self.assertEqual(self.cash(self.sam), D('95749.62'))
        self.assertIn('Corrected 0 account(s)', out.getvalue())

    def test_new_trades_are_never_corrected(self):
        call_command('repair_currency_charges', '--apply', stdout=StringIO())
        self.market_order(self.sam_client, 'BUY', 'RELIANCE.NS', 5)
        cash = self.cash(self.sam)
        self.assertEqual(repair_account(self.sam.pk, apply=True).buying_power_change, D('0'))
        self.assertEqual(self.cash(self.sam), cash)

    def test_an_account_that_would_go_negative_is_left_alone(self):
        # Sold rupee stock, was credited the raw number as dollars, and has spent it.
        self.legacy_trade(self.sam, 'SELL', 'RELIANCE.NS', 5, '20000', 'INR')
        UserProfile.objects.filter(pk=self.sam.pk).update(buying_power=D('10'))
        report = repair_account(self.sam.pk, apply=True)
        self.assertIn('below zero', report.skipped)
        self.assertEqual(self.cash(self.sam), D('10.00'))
        self.assertFalse(Trade.objects.filter(settled_amount__isnull=False).exists())

    def test_a_pending_limit_order_gets_its_reservation_corrected(self):
        order = LimitOrder.objects.create(user=self.sam, symbol='RELIANCE.NS', name='Reliance', trade_type='BUY',
                                          shares=D('5'), limit_price=D('1300'), currency='INR')
        UserProfile.objects.filter(pk=self.sam.pk).update(buying_power=D('82655.10'))      # 6,500 set aside
        repair_account(self.sam.pk, apply=True)
        order.refresh_from_db()
        self.assertEqual(order.reserved_amount, D('81.25'))
        self.assertEqual(self.cash(self.sam), D('95749.62') - D('81.25'))


class FxTests(CurrencyTestCase):
    def test_rates_and_rounding(self):
        self.assertEqual(fx.rate('INR', 'USD'), D('1') / D('80'))
        self.assertEqual(fx.rate('EUR', 'INR'), D('100'))
        self.assertEqual(fx.convert(D('6678'), 'INR', 'USD', fx.CHARGE), D('83.48'))
        self.assertEqual(fx.convert(D('6678'), 'INR', 'USD', fx.CREDIT), D('83.47'))
        self.assertEqual(fx.convert(D('12.345'), 'usd', 'USD'), D('12.345'))     # same currency: untouched
        self.rates['INR'] = 86.0
        self.assertEqual(fx.convert(D('6450'), 'INR', 'USD', fx.CHARGE), D('75.00'))    # exactly 75: no extra cent
        self.rates['INR'] = 80.0
        with self.assertRaises(fx.FxUnavailable):
            fx.convert(D('1'), 'XXX', 'USD')
        self.rates['INR'] = 0
        with self.assertRaises(fx.FxUnavailable):
            fx.rate('USD', 'INR')

    def test_exchange_rates_endpoint_gives_the_rates_trades_use(self):
        rates = self.sam_client.get('/api/users/exchange-rates/').json()['rates']
        self.assertEqual((rates['USD'], rates['INR'], rates['EUR']), (1.0, 80.0, 0.8))


class BenchmarkWorkerTests(AgentAPITestCase):
    def test_the_worker_scores_runs_past_their_deadline(self):
        client, agent = self.register('deadline-model')
        response = self.start(client, 'earnings-day')
        self.assertEqual(response.status_code, 201, response.content)
        run = BenchmarkRun.objects.get(pk=response.json()['id'])
        self.assertEqual(jobs.finalize_benchmark_runs(), {})
        BenchmarkRun.objects.filter(pk=run.pk).update(ends_at=timezone.now() - timedelta(minutes=1))
        self.assertEqual(jobs.finalize_benchmark_runs(), {'finalized': 1})
        run.refresh_from_db()
        self.assertNotEqual(run.status, 'running')
        self.assertIsNotNone(run.finalized_at)
        self.assertEqual(jobs.finalize_benchmark_runs(), {})


class WorkerCommandTests(PeopleTestCase):
    def test_run_once_runs_the_jobs_and_exits(self):
        casey, client = self.person('casey')
        self.limit(client, 'BUY', 'AAPL', 10, 140)
        self.market.prices['AAPL'] = 135.0
        out = StringIO()
        call_command('run_worker', '--once', '--job', 'fill_limit_orders', stdout=out)
        self.assertIn("fill_limit_orders: {'filled': 1}", out.getvalue())
        call_command('run_worker', '--once', stdout=StringIO())
        self.assertEqual(LimitOrder.objects.get().status, 'FILLED')


class MarketCalendarTests(SimpleTestCase):
    """The real exchange calendars, on known 2026 dates."""

    NY = ZoneInfo('America/New_York')
    IST = ZoneInfo('Asia/Kolkata')

    def status(self, symbol, *when, tz=NY, market='US'):
        return is_market_open(market, symbol, now=datetime(*when, tzinfo=tz))

    def test_us_holidays_and_early_closes(self):
        thanksgiving = self.status('AAPL', 2026, 11, 26, 11)
        self.assertFalse(thanksgiving['is_open'])
        self.assertIn('closed for Thanksgiving', thanksgiving['reason'])
        self.assertTrue(self.status('AAPL', 2026, 11, 27, 12, 30)['is_open'])
        after_early_close = self.status('AAPL', 2026, 11, 27, 13, 30)
        self.assertFalse(after_early_close['is_open'])
        self.assertIn('closed early today, at 1:00 PM ET', after_early_close['reason'])
        self.assertIn('Christmas', self.status('AAPL', 2026, 12, 25, 11)['reason'])
        self.assertFalse(self.status('AAPL', 2026, 12, 5, 12)['is_open'])        # Saturday
        normal = self.status('AAPL', 2026, 12, 7, 10)
        self.assertEqual((normal['is_open'], normal['source']), (True, 'calendar'))
        self.assertFalse(self.status('AAPL', 2026, 12, 7, 16, 1)['is_open'])

    def test_indian_symbols_trade_on_indian_hours(self):
        self.assertFalse(self.status('RELIANCE.NS', 2026, 11, 10, 11, tz=self.IST)['is_open'])   # a holiday
        self.assertTrue(self.status('RELIANCE.NS', 2026, 12, 7, 11, tz=self.IST)['is_open'])
        # 10 AM in New York is 8:30 PM in India: the US is open, India isn't, whatever the account's market.
        self.assertFalse(self.status('TCS.NS', 2026, 12, 7, 10, market='US')['is_open'])
        self.assertTrue(self.status('AAPL', 2026, 12, 7, 10, market='IN')['is_open'])

    def test_crypto_is_always_open(self):
        self.assertTrue(self.status('BTC-USD', 2026, 12, 25, 3)['is_open'])

    def test_falls_back_to_weekday_hours_past_the_calendars_data(self):
        status = self.status('RELIANCE.NS', 2030, 1, 7, 11, tz=self.IST)     # a Monday
        self.assertEqual((status['is_open'], status['source']), (True, 'schedule'))
