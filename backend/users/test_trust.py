"""
Tests for the trust and robustness fixes: sign-in protection, stored secrets,
exchange-rate trust, XP rules, leaderboard minimums, demo accounts, honest
empty states, the coach score and the backtest fills.
"""
from datetime import timedelta
from decimal import Decimal
from unittest import mock

import pandas as pd
import pyotp
from django.core.cache import cache
from django.test import RequestFactory, SimpleTestCase, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from stocks.services.currency_service import CurrencyExchangeService
from stocks.services.stock_service import StockService

from . import crypto, xp_service
from .backtesting import engine
from .coaching.scoring import compute_trading_score
from .models import LimitOrder, PortfolioSnapshot, Trade, UserProfile, UserSettings, XpAward
from .stats import trade_stats
from .test_trading import CurrencyTestCase, PeopleTestCase, TRUSTED_RATES
from .views import get_user, optional_user

D = Decimal
PASSWORD = 'Paper-trade-42!'


def pending_token(user) -> str:
    """The token handed out between the password and the 2FA code."""
    temp = RefreshToken()
    temp['user_id'] = str(user.id)
    temp['is_2fa_pending'] = True
    return str(temp.access_token)


class SignInTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = UserProfile.objects.create(username='sam', email='sam@example.com', name='Sam',
                                               is_email_verified=True)
        self.user.set_password(PASSWORD)
        self.user.save()
        self.client_ = APIClient()

    def login(self, password, email='sam@example.com', ip='10.0.0.1'):
        return self.client_.post('/api/auth/login/', {'email': email, 'password': password},
                                 format='json', REMOTE_ADDR=ip)

    def test_a_2fa_pending_token_is_not_a_sign_in(self):
        token = pending_token(self.user)
        response = self.client_.get('/api/auth/me/', HTTP_AUTHORIZATION=f'Bearer {token}')
        self.assertEqual(response.status_code, 401)
        request = RequestFactory().get('/', HTTP_AUTHORIZATION=f'Bearer {token}')
        self.assertIsNone(optional_user(request))

    def test_a_real_token_still_signs_in(self):
        refresh = RefreshToken()
        refresh['user_id'] = str(self.user.id)
        token = str(refresh.access_token)
        request = RequestFactory().get('/', HTTP_AUTHORIZATION=f'Bearer {token}')
        self.assertEqual(get_user(request).pk, self.user.pk)

    def test_wrong_passwords_lock_the_account_for_a_while(self):
        for _ in range(5):
            self.assertEqual(self.login('wrong').status_code, 401)
        locked = self.login(PASSWORD)
        self.assertEqual(locked.status_code, 429)
        self.assertEqual(locked.json()['code'], 'locked')
        self.assertIn('Retry-After', locked)
        # Another address is still locked out of this account.
        self.assertEqual(self.login(PASSWORD, ip='10.0.0.2').status_code, 429)

    def test_a_success_clears_the_count(self):
        for _ in range(4):
            self.login('wrong')
        self.assertEqual(self.login(PASSWORD).status_code, 200)
        for _ in range(4):
            self.login('wrong')
        self.assertEqual(self.login(PASSWORD).status_code, 200)

    @override_settings(LOGIN_LOCKOUT_SECONDS=0)
    def test_the_lock_ends(self):
        for _ in range(6):
            self.login('wrong')
        self.assertEqual(self.login(PASSWORD).status_code, 200)

    def test_an_unknown_email_counts_too(self):
        for _ in range(5):
            self.login('wrong', email='nobody@example.com')
        self.assertEqual(self.login('wrong', email='nobody@example.com').status_code, 429)


class TwoFactorTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = UserProfile.objects.create(username='sam', email='sam@example.com', name='Sam',
                                               is_email_verified=True)
        self.client_ = APIClient()
        self.client_.force_authenticate(self.user)

    def enable(self) -> str:
        secret = self.client_.post('/api/users/2fa/setup/').json()['secret']
        self.user.refresh_from_db()
        self.assertTrue(crypto.is_encrypted(self.user.totp_secret))
        self.assertNotIn(secret, self.user.totp_secret)
        response = self.client_.post('/api/users/2fa/verify/', {'code': pyotp.TOTP(secret).now()}, format='json')
        self.assertEqual(response.status_code, 200, response.content)
        return secret

    def verify(self, code):
        return APIClient().post('/api/auth/2fa/verify/', {'temp_token': pending_token(self.user), 'code': code},
                                format='json')

    def test_the_secret_is_stored_encrypted_and_still_works(self):
        secret = self.enable()
        self.assertEqual(self.verify(pyotp.TOTP(secret).now()).status_code, 200)

    def test_a_code_signs_in_only_once(self):
        secret = self.enable()
        code = pyotp.TOTP(secret).now()
        self.assertEqual(self.verify(code).status_code, 200)
        self.assertEqual(self.verify(code).status_code, 400)

    def test_wrong_codes_are_limited(self):
        secret = self.enable()
        for _ in range(5):
            self.assertEqual(self.verify('000000').status_code, 400)
        self.assertEqual(self.verify(pyotp.TOTP(secret).now()).status_code, 429)


class LinkTokenTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = UserProfile.objects.create(username='sam', email='sam@example.com', name='Sam',
                                               is_email_verified=True)
        self.user.set_password(PASSWORD)
        self.user.save()

    def test_only_a_hash_of_the_reset_link_is_stored(self):
        sent = {}

        def capture(user, url):
            sent['url'] = url
            return True, None

        with mock.patch('users.security_views.send_password_reset_email', side_effect=capture):
            self.assertEqual(APIClient().post('/api/auth/forgot-password/', {'email': 'sam@example.com'},
                                              format='json').status_code, 200)
        token = sent['url'].split('token=')[1]
        self.user.refresh_from_db()
        self.assertNotEqual(self.user.password_reset_token, token)
        self.assertEqual(self.user.password_reset_token, crypto.hash_token(token))
        # Someone with the database's value can't use it as a link.
        stolen = APIClient().post('/api/auth/reset-password/',
                                  {'token': self.user.password_reset_token, 'password': 'An0ther-pass!'},
                                  format='json')
        self.assertEqual(stolen.status_code, 400)
        used = APIClient().post('/api/auth/reset-password/', {'token': token, 'password': 'An0ther-pass!'},
                                format='json')
        self.assertEqual(used.status_code, 200, used.content)

    def test_the_email_link_is_checked_by_hash(self):
        from .email_service import generate_verification_token
        token = generate_verification_token()
        self.user.is_email_verified = False
        self.user.email_verification_token = crypto.hash_token(token)
        self.user.save()
        response = APIClient().post('/api/auth/verify-email/', {'token': token}, format='json')
        self.assertEqual(response.status_code, 200, response.content)
        self.user.refresh_from_db()
        self.assertTrue(self.user.is_email_verified)


class CryptoTests(SimpleTestCase):
    def test_an_old_key_can_still_read(self):
        with self.settings(SECRET_KEY='old-key'):
            stored = crypto.encrypt('JBSWY3DPEHPK3PXP', 'totp')
        with self.settings(SECRET_KEY='new-key', SECRET_KEY_FALLBACKS=['old-key']):
            self.assertEqual(crypto.decrypt(stored, 'totp'), 'JBSWY3DPEHPK3PXP')
        with self.settings(SECRET_KEY='new-key', SECRET_KEY_FALLBACKS=[]):
            with self.assertRaises(crypto.SecretUnreadable):
                crypto.decrypt(stored, 'totp')

    def test_purposes_are_kept_apart(self):
        stored = crypto.encrypt('x', 'totp')
        with self.assertRaises(crypto.SecretUnreadable):
            crypto.decrypt(stored, 'model-connection')


class ExchangeRateSourceTests(TestCase):
    def setUp(self):
        cache.clear()

    def response(self, payload):
        reply = mock.Mock()
        reply.json.return_value = payload
        reply.raise_for_status.return_value = None
        return reply

    def test_the_central_bank_rates_are_used_without_a_key(self):
        payload = {'base': 'USD', 'date': '2026-12-18', 'rates': {'INR': 92.38, 'EUR': 0.934}}
        with mock.patch('stocks.services.currency_service.requests.get', return_value=self.response(payload)), \
                mock.patch.object(CurrencyExchangeService, '_get_api_key', return_value=None):
            rates = CurrencyExchangeService.get_rates()
            info = CurrencyExchangeService.get_rate_info()
        self.assertEqual(rates['INR'], 92.38)
        self.assertEqual(info['source'], 'frankfurter')
        self.assertEqual(info['asOf'], '2026-12-18')
        self.assertTrue(info['trusted'])

    def test_the_built_in_table_is_not_trusted_and_is_retried_soon(self):
        with mock.patch('stocks.services.currency_service.requests.get', side_effect=OSError('offline')), \
                mock.patch.object(CurrencyExchangeService, '_get_api_key', return_value=None), \
                mock.patch.object(CurrencyExchangeService, '_get_admin_rates', return_value=None), \
                mock.patch('stocks.services.currency_service.cache.set_many') as set_many:
            CurrencyExchangeService.get_rates()
        self.assertEqual(set_many.call_args.args[1], CurrencyExchangeService.FALLBACK_CACHE_TIMEOUT)


class UntrustedRateTests(CurrencyTestCase):
    """When only the built-in rates are left, money doesn't move across currencies."""

    def go_offline(self):
        self.rate_info = {'source': 'hardcoded', 'label': 'Built-in', 'asOf': None, 'trusted': False}

    def test_a_cross_currency_trade_waits(self):
        self.go_offline()
        response = self.market_order(self.sam_client, 'BUY', 'RELIANCE.NS', 5)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['code'], 'fx_unavailable')
        self.assertEqual(self.cash(self.sam), D('100000'))

    def test_a_same_currency_trade_still_works(self):
        _, una_client = self.account('una', 'USD', 'US', 100000)
        self.go_offline()
        response = self.market_order(una_client, 'BUY', 'AMD', 1)
        self.assertEqual(response.status_code, 201, response.content)

    def test_a_limit_order_stays_pending_instead_of_being_cancelled(self):
        from .trading import try_fill_limit_order
        order_id = self.limit(self.sam_client, 'BUY', 'RELIANCE.NS', 5, 1400).json()['order']['id']
        self.go_offline()
        outcome = try_fill_limit_order(order_id)
        self.assertEqual(outcome.status, 'waiting')
        self.assertEqual(LimitOrder.objects.get(pk=order_id).status, 'PENDING')

    def test_switching_currency_waits(self):
        self.go_offline()
        response = self.sam_client.post('/api/users/currency/', {'currency': 'INR'}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(UserSettings.objects.get(user=self.sam).currency, 'USD')

    def test_the_rates_endpoint_says_where_rates_come_from(self):
        body = self.sam_client.get('/api/users/exchange-rates/').json()
        self.assertEqual(body['source'], TRUSTED_RATES)


class XpTests(PeopleTestCase):
    def setUp(self):
        super().setUp()
        self.casey, self.client_ = self.person('casey')

    def trade(self, side, symbol, shares, when):
        return Trade.objects.create(user=self.casey, symbol=symbol, name=symbol, trade_type=side,
                                    shares=D(shares), price=D('100'), total=D(shares) * 100, executed_at=when)

    def xp(self):
        self.casey.refresh_from_db()
        return self.casey.xp

    def test_trade_xp_stops_after_a_few_trades_a_day(self):
        now = timezone.now()
        for n in range(6):
            xp_service.award_trade_xp(self.casey, self.trade('BUY', f'S{n}', 1, now))
        expected = xp_service.TRADE_XP_PER_DAY * xp_service.XP_TRADE_EXECUTED + xp_service.XP_FIRST_TRADE_BONUS
        self.assertEqual(self.xp(), expected)

    def test_a_same_day_flip_earns_no_profit_xp(self):
        now = timezone.now()
        self.trade('BUY', 'AAPL', 1, now - timedelta(hours=1))
        sell = self.trade('SELL', 'AAPL', 1, now)
        sell.price = D('120')
        sell.save()
        xp_service.award_trade_xp(self.casey, sell, avg_buy_price=100.0)
        self.assertFalse(XpAward.objects.filter(user=self.casey, kind='profitable_sell').exists())

    def test_a_held_winner_earns_profit_xp_once(self):
        now = timezone.now()
        self.trade('BUY', 'AAPL', 1, now - timedelta(days=3))
        sell = self.trade('SELL', 'AAPL', 1, now)
        sell.price = D('120')
        sell.save()
        xp_service.award_trade_xp(self.casey, sell, avg_buy_price=100.0)
        xp_service.award_trade_xp(self.casey, sell, avg_buy_price=100.0)
        self.assertEqual(XpAward.objects.filter(user=self.casey, kind='profitable_sell').count(), 1)

    def test_holding_count_milestones_no_longer_pay(self):
        self.assertFalse(hasattr(xp_service, 'XP_5_HOLDINGS'))

    def snapshot(self, day, value, contributed=100000):
        PortfolioSnapshot.objects.create(user=self.casey, date=day, currency='USD', cash=D(value),
                                         holdings_value=D('0'), total_value=D(value), contributed=D(contributed))

    def test_a_steady_month_is_rewarded_once(self):
        start = timezone.localdate().replace(day=1) - timedelta(days=1)
        start = start.replace(day=1)
        for n in range(12):
            self.snapshot(start + timedelta(days=n), 100000 + n * 100)
        self.assertEqual(xp_service.award_steady_months(), 1)
        self.assertEqual(xp_service.award_steady_months(), 0)
        self.assertEqual(self.xp(), xp_service.XP_STEADY_MONTH)

    def test_a_deep_drawdown_is_not_steady(self):
        start = (timezone.localdate().replace(day=1) - timedelta(days=1)).replace(day=1)
        values = [100000, 104000, 90000] + [105000] * 9
        for n, value in enumerate(values):
            self.snapshot(start + timedelta(days=n), value)
        self.assertEqual(xp_service.award_steady_months(), 0)

    def test_money_received_is_not_a_gain(self):
        start = (timezone.localdate().replace(day=1) - timedelta(days=1)).replace(day=1)
        for n in range(12):
            # The value rises only because 5,000 was transferred in on day 6.
            contributed = 100000 if n < 6 else 105000
            self.snapshot(start + timedelta(days=n), contributed, contributed)
        self.assertEqual(xp_service.award_steady_months(), 0)


class LeaderboardTests(PeopleTestCase):
    def board(self, client=None):
        response = (client or self.anon).get('/api/users/leaderboard/')
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def trade_for(self, user, n, days_ago):
        for i in range(n):
            Trade.objects.create(user=user, symbol='AAPL', name='Apple', trade_type='BUY', shares=D('1'),
                                 price=D('150'), total=D('150'),
                                 executed_at=timezone.now() - timedelta(days=days_ago, minutes=i))

    @override_settings(LEADERBOARD_MIN_TRADES=5, LEADERBOARD_MIN_DAYS=7)
    def test_new_accounts_wait_to_rank_and_see_their_progress(self):
        veteran, _ = self.person('veteran')
        newcomer, client = self.person('newcomer')
        self.trade_for(veteran, 6, days_ago=10)
        self.trade_for(newcomer, 2, days_ago=1)
        body = self.board(client)
        self.assertEqual([e['username'] for e in body['leaderboard']], ['veteran'])
        self.assertEqual(body['myProgress'], {'trades': 2, 'tradesNeeded': 5, 'days': 1, 'daysNeeded': 7,
                                              'qualified': False})
        self.assertEqual(body['minimums'], {'trades': 5, 'days': 7})

    def test_demo_accounts_stay_off_unless_asked_for(self):
        demo, _ = self.person('demo-leo')
        demo.is_demo = True
        demo.save()
        self.trade_for(demo, 1, days_ago=0)
        self.assertEqual(self.board()['leaderboard'], [])
        cache.clear()
        with self.settings(SHOW_DEMO_ACCOUNTS=True):
            entries = self.board()['leaderboard']
        self.assertEqual([(e['username'], e['isDemo']) for e in entries], [('demo-leo', True)])

    def test_a_win_rate_needs_a_sell(self):
        casey, _ = self.person('casey')
        self.trade_for(casey, 1, days_ago=0)
        entry = self.board()['leaderboard'][0]
        self.assertIsNone(entry['winRate'])
        self.assertEqual(entry['closedTrades'], 0)
        response = self.anon.get('/api/users/leaderboard/?sort=win_rate')
        self.assertEqual(response.status_code, 200)

    def test_the_public_profile_labels_demo_accounts(self):
        demo, _ = self.person('demo-maria')
        demo.is_demo = True
        demo.save()
        self.assertTrue(self.anon.get('/api/users/profile/demo-maria/public/').json()['isDemo'])


class EmptyStateTests(SimpleTestCase):
    def test_no_sells_means_no_win_rate(self):
        stats = trade_stats([])
        self.assertIsNone(stats['winRate'])
        self.assertEqual(stats['closedTrades'], 0)


class CoachScoreTests(SimpleTestCase):
    def trades(self, buys, sells=0):
        now = timezone.now()
        rows = [{'trade_type': 'BUY', 'symbol': 'AAPL', 'price': 100, 'shares': 1, 'total': 100,
                 'currency': 'USD', 'executed_at': now - timedelta(days=30 - i)} for i in range(buys)]
        rows += [{'trade_type': 'SELL', 'symbol': 'AAPL', 'price': 110, 'shares': 1, 'total': 110,
                  'currency': 'USD', 'executed_at': now - timedelta(days=5 - i)} for i in range(sells)]
        return rows

    def holding(self):
        return [{'symbol': 'AAPL', 'shares': 2, 'avg_cost': 100, 'current_price': 110, 'currency': 'USD'}]

    def test_nothing_to_judge_means_no_score_and_no_grade(self):
        result = compute_trading_score(self.trades(3), [], [], 99700, 100000)
        self.assertIsNone(result['scores']['timing']['score'])
        self.assertIsNone(result['scores']['diversification']['score'])
        self.assertIsNone(result['grade'])
        self.assertIn('Early read', result['gradeNote'])
        scored = [d['score'] for d in result['scores'].values() if d['score'] is not None]
        self.assertEqual(result['overall'], round(sum(scored) / len(scored), 1))

    def test_every_point_is_explained(self):
        result = compute_trading_score(self.trades(8, 3), self.holding(), [], 99500, 100000)
        for dim in result['scores'].values():
            if dim['score'] is None:
                continue
            total = dim['base'] + sum(f['points'] for f in dim['factors'])
            self.assertEqual(dim['score'], max(0, min(100, total)))
        self.assertIsNotNone(result['grade'])

    def test_tips_and_the_coach_prompt_handle_unscored_dimensions(self):
        from .coaching.llm import _build_context_text
        from .coaching.tips import generate_tips
        scores = compute_trading_score(self.trades(3), [], [], 99700, 100000)
        portfolio = {'hasData': True, 'summary': {'winRate': None, 'sells': 0, 'buys': 3, 'totalTrades': 3,
                                                  'holdingsCount': 0}}
        generate_tips(portfolio, [], scores)
        text = _build_context_text({'portfolio': portfolio, 'scores': scores, 'patterns': []})
        self.assertIn('Win rate: no sells yet', text)
        self.assertIn('not scored', text)


def bars(rows):
    """A daily OHLC frame from (open, high, low, close) rows."""
    index = pd.date_range('2026-01-05', periods=len(rows), freq='B')
    return pd.DataFrame([{'open': o, 'high': h, 'low': lo, 'close': c, 'volume': 1000} for o, h, lo, c in rows],
                        index=index)


# Enter when the close is above 100, leave when it is below 100; all money in.
ABOVE_100 = {
    'indicators': [],
    'entryConditions': {'logic': 'AND', 'rules': [{'leftOperand': 'PRICE', 'operator': 'GREATER_THAN',
                                                   'rightType': 'NUMBER', 'rightValue': 100}]},
    'exitConditions': {'logic': 'AND', 'rules': [{'leftOperand': 'PRICE', 'operator': 'LESS_THAN',
                                                  'rightType': 'NUMBER', 'rightValue': 100}]},
    'positionSizing': {'method': 'PERCENT_PORTFOLIO', 'value': 100},
    'costs': {'commissionPercent': 0, 'slippagePercent': 0},
}


class BacktestFillTests(SimpleTestCase):
    def run_on(self, rows, config=ABOVE_100):
        with mock.patch.object(engine, '_fetch_data', return_value=bars(rows)):
            return engine.run_backtest(config, 'TEST', '2026-01-01', '2026-03-01', initial_capital=10000)

    FLAT = [(95, 96, 94, 95)] * 3

    def test_a_signal_fills_at_the_next_open(self):
        rows = self.FLAT + [(98, 102, 97, 101), (105, 110, 104, 108)] + [(108, 109, 107, 108)] * 6
        trade = self.run_on(rows)['trades'][0]
        self.assertEqual(trade['entryDate'], '2026-01-09')     # the bar after the signal (Thu 8th)
        self.assertEqual(trade['entryPrice'], 105)               # its open, not the signal bar's close

    def test_costs_come_out_of_the_result(self):
        rows = self.FLAT + [(98, 102, 97, 101)] + [(105, 110, 104, 108)] * 6
        free = self.run_on(rows)
        costly = self.run_on(rows, {**ABOVE_100, 'costs': {'commissionPercent': 0.5, 'slippagePercent': 0.2}})
        self.assertLess(costly['statistics']['totalReturn'], free['statistics']['totalReturn'])
        self.assertGreater(costly['statistics']['costs']['commissionPaid'], 0)

    def test_a_gap_through_the_stop_fills_at_the_open(self):
        config = {**ABOVE_100, 'stopLoss': {'type': 'PERCENT', 'value': 5}}
        rows = self.FLAT + [(98, 102, 97, 101), (100, 101, 99, 100.5), (80, 82, 78, 81)] + [(81, 82, 80, 81)] * 5
        trade = self.run_on(rows, config)['trades'][0]
        self.assertEqual(trade['exitReason'], 'STOP_LOSS')
        self.assertEqual(trade['exitPrice'], 80)                 # not the 95 stop it gapped past

    def test_buy_and_hold_is_real(self):
        rows = [(100, 101, 99, 100)] + [(100, 101, 99, 100)] * 8 + [(120, 121, 119, 120)]
        stats = self.run_on(rows)['statistics']
        self.assertAlmostEqual(stats['buyAndHoldReturnPercent'], 20.0, places=1)

    def test_risk_sizing_uses_the_configured_stop(self):
        self.assertEqual(engine.stop_distance({'type': 'PERCENT', 'value': 2}, 100), 0.02)
        self.assertEqual(engine.stop_distance(None, 100), 0.05)

    def test_results_say_which_dates_the_prices_cover(self):
        stats = self.run_on([(101, 102, 100, 101)] * 12)['statistics']
        self.assertEqual((stats['dataStart'], stats['dataEnd']), ('2026-01-05', '2026-01-20'))

    def test_too_little_history_says_why(self):
        result = self.run_on([(101, 102, 100, 101)] * 4)
        self.assertIn('4 trading days', result['error'])
        self.assertIn('listed recently', result['error'])

    def test_kelly_after_only_losses_sizes_to_zero(self):
        losses = [mock.Mock(pnl=-10, pnl_percent=-2.0) for _ in range(5)]
        self.assertEqual(engine._calc_shares({'method': 'KELLY_CRITERION'}, 10000, 100, losses), 0)
        wins = [mock.Mock(pnl=10, pnl_percent=2.0) for _ in range(5)]
        self.assertEqual(engine._calc_shares({'method': 'KELLY_CRITERION'}, 10000, 100, wins), 25)

    def test_a_download_failure_is_reported(self):
        with mock.patch.object(engine, '_fetch_data', side_effect=OSError('timed out')):
            result = engine.run_backtest(ABOVE_100, 'TEST', '2026-01-01', '2026-03-01')
        self.assertIn('timed out', result['error'])


class SharedCacheTests(SimpleTestCase):
    def test_clearing_makes_every_old_entry_unreachable(self):
        service = StockService.__new__(StockService)
        before = service._key('quote', 'AAPL')
        service.clear_cache()
        self.assertNotEqual(service._key('quote', 'AAPL'), before)
