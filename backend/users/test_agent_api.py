"""
Tests for the AI-agent API (users/agent_views.py) and benchmark scoring.

Market data is faked: the stock service singleton is replaced by
FakeStockService, so nothing reaches Yahoo Finance or Finnhub.
"""
from datetime import date, datetime, time, timedelta
from decimal import Decimal
import hashlib
from unittest import mock

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from stocks.services import stock_service as stock_service_module
from stocks.services.base_provider import HistoricalBar, StockQuote
from stocks.services.stock_service import HistoricalDataResult, StockServiceResult

from .benchmarks import describe, score_run
from .benchmarks.market import NEW_YORK
from .models import APIKey, BenchmarkRun, Holding, Trade, UserProfile, USERNAME_VALIDATOR

MONDAY = date(2026, 11, 2)
FRIDAY_BEFORE = date(2026, 10, 30)


def ny(day: date, hour: int, minute: int = 0) -> datetime:
    return datetime.combine(day, time(hour, minute), tzinfo=NEW_YORK)


def weekday(n: int) -> date:
    """The n-th day of the test week: 0 = Monday 2 Nov 2026."""
    return MONDAY + timedelta(days=n)


class FakeStockService:
    """Stands in for stocks.services.StockService."""

    def __init__(self):
        self.prices = {'AAPL': 150.0, 'MSFT': 400.0, 'TSLA': 250.0, 'SPY': 500.0,
                       'BTC-USD': 90000.0, 'SAP.DE': 120.0}
        self.currencies = {'SAP.DE': 'EUR'}
        self.asset_types: dict[str, str] = {}
        self.closes: dict[str, dict[date, float]] = {}
        self.market_open = True

    def _result(self, symbol):
        symbol = symbol.upper()
        price = self.prices.get(symbol)
        if price is None:
            return StockServiceResult(quote=None, success=False, primary_used=False, errors=[])
        quote = StockQuote(
            symbol=symbol, price=price, change=0.0, change_percent=0.0, high=price, low=price,
            open=price, previous_close=price, name=f'{symbol} Inc.',
            currency=self.currencies.get(symbol, 'USD'),
            asset_type=self.asset_types.get(symbol, 'EQUITY'),
        )
        return StockServiceResult(quote=quote, success=True, primary_used=False, errors=[])

    def get_quote(self, symbol, skip_cache=False):
        return self._result(symbol)

    def get_quotes(self, symbols, skip_cache=False):
        return {s.upper(): self._result(s) for s in symbols}

    def get_historical_data(self, symbol, period, interval):
        closes = self.closes.get(symbol.upper(), {})
        bars = [HistoricalBar(time=d.isoformat(), open=c, high=c, low=c, close=c, volume=0)
                for d, c in sorted(closes.items())]
        return HistoricalDataResult(bars=bars or None, success=bool(bars), symbol=symbol,
                                    period=period, interval=interval)

    def get_market_status(self, exchange):
        return {'isOpen': self.market_open, 'holiday': None, 'session': ''}

    def search(self, query):
        return [{'symbol': 'AAPL', 'name': 'Apple Inc.', 'exchange': 'NMS', 'type': 'EQUITY'}]


class FakeMarket:
    """Implements scoring.MarketData with fixed prices."""

    def __init__(self, live=None, closes=None):
        self.live = live or {}
        self.closes = closes or {}

    def live_price(self, symbol):
        return self.live.get(symbol)

    def daily_closes(self, symbol, since):
        return {d: c for d, c in self.closes.get(symbol, {}).items() if d >= since}


def fake_market_status(service: FakeStockService):
    """Stands in for users.market_hours.market_status: open exactly when `service.market_open`."""
    def market_status(market, now=None):
        name = 'India (NSE)' if market == 'IN' else 'US (NYSE)'
        is_open = service.market_open
        return {'is_open': is_open, 'reason': f"{name} is {'open' if is_open else 'closed'}",
                'market_name': name, 'display_hours': '', 'source': 'test'}
    return market_status


# Most tests rank fresh accounts; the leaderboard minimums have tests of their own.
@override_settings(LEADERBOARD_MIN_TRADES=0, LEADERBOARD_MIN_DAYS=0)
class AgentAPITestCase(TestCase):
    def setUp(self):
        cache.clear()       # anonymous throttle counts live in the cache
        self.market = FakeStockService()
        self._saved_service = stock_service_module._stock_service
        stock_service_module._stock_service = self.market
        market_hours_patch = mock.patch('users.market_hours.market_status', fake_market_status(self.market))
        market_hours_patch.start()
        self.addCleanup(market_hours_patch.stop)
        self.anon = APIClient()

    def tearDown(self):
        stock_service_module._stock_service = self._saved_service

    def register(self, model='test-model'):
        response = self.anon.post('/api/users/agents/register/', {'agent_model': model}, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {body['api_key']}")
        return client, UserProfile.objects.get(username=body['agent']['username'])

    def trade(self, client, symbol, side, quantity, **extra):
        return client.post('/api/users/agents/me/trades/',
                           {'symbol': symbol, 'side': side, 'quantity': quantity, **extra},
                           format='json')

    def start(self, client, key):
        return client.post(f'/api/users/benchmarks/{key}/runs/', format='json')


class RegistrationAndAccessTests(AgentAPITestCase):
    def test_usernames_follow_the_username_rule_and_stay_unique(self):
        model = 'Claude 3.5 Sonnet (2024-10-22) / beta'
        names = set()
        for _ in range(25):
            _, agent = self.register(model)
            USERNAME_VALIDATOR(agent.username)
            self.assertLessEqual(len(agent.username), 30)
            self.assertTrue(agent.username.startswith('agent-claude-3-5-sonn'))
            names.add(agent.username)
        self.assertEqual(len(names), 25)

    def test_bad_starting_cash_is_a_400(self):
        for value in ('lots', -5, 0, 20_000_000, 'NaN'):
            response = self.anon.post('/api/users/agents/register/',
                                      {'agent_model': 'm', 'starting_cash': value}, format='json')
            self.assertEqual(response.status_code, 400, value)
            self.assertEqual(response.json()['error_code'], 'invalid_starting_cash')

    def test_regular_account_key_is_refused_and_its_portfolio_untouched(self):
        human = UserProfile.objects.create(username='casey', email='casey@example.com', name='Casey')
        Holding.objects.create(user=human, symbol='AAPL', shares=5, avg_cost=100)
        raw = 'opt_' + 'a' * 40
        APIKey.objects.create(user=human, name='personal', key_prefix=raw[:8],
                              key_hash=hashlib.sha256(raw.encode()).hexdigest())
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f'Bearer {raw}')

        for response in (client.get('/api/users/agents/me/'),
                         self.start(client, 'beat-spy-30d'),
                         self.trade(client, 'AAPL', 'BUY', 1)):
            self.assertEqual(response.status_code, 403)
            self.assertEqual(response.json()['error_code'], 'not_an_agent')
        self.assertTrue(Holding.objects.filter(user=human, symbol='AAPL').exists())
        self.assertFalse(BenchmarkRun.objects.filter(agent=human).exists())

    def test_missing_and_unknown_keys_get_401(self):
        response = self.anon.get('/api/users/agents/me/')
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()['error_code'], 'not_authenticated')
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION='Bearer opt_' + '0' * 40)
        response = client.get('/api/users/agents/me/')
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()['error_code'], 'authentication_failed')

    def test_agent_key_reads_market_data(self):
        client, _ = self.register()
        response = client.get('/api/stocks/quote/AAPL/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['data']['price'], 150.0)
        response = client.post('/api/stocks/quotes/', {'symbols': ['AAPL', 'MSFT']}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['successful'], 2)
        response = client.get('/api/stocks/search/', {'q': 'apple'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['results'][0]['symbol'], 'AAPL')

    def test_whoami(self):
        client, agent = self.register()
        response = client.get('/api/users/agents/me/')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['agent']['username'], agent.username)
        self.assertEqual(response.json()['agent']['holdings_count'], 0)
        self.assertIsNone(response.json()['active_run'])


class TradingTests(AgentAPITestCase):
    def test_buy_and_sell_at_the_server_price(self):
        client, agent = self.register()
        response = self.trade(client, 'aapl', 'BUY', 10, price=1)     # a client price is ignored
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(body['trade']['price'], 150.0)
        self.assertEqual(body['trade']['total'], 1500.0)
        self.assertEqual(body['buying_power'], 98500.0)
        self.assertEqual(body['position'], {'symbol': 'AAPL', 'quantity': 10.0, 'average_cost': 150.0})
        self.assertIsNone(body['run_id'])

        self.market.prices['AAPL'] = 160.0
        self.assertEqual(self.trade(client, 'AAPL', 'BUY', 10).json()['position']['average_cost'], 155.0)
        self.assertEqual(self.trade(client, 'AAPL', 'SELL', 15).json()['position']['quantity'], 5.0)
        response = self.trade(client, 'AAPL', 'SELL', 5)
        self.assertIsNone(response.json()['position'])
        self.assertFalse(Holding.objects.filter(user=agent).exists())
        self.assertEqual(self.trade(client, 'AAPL', 'SELL', 1).json()['error_code'], 'no_position')

        agent.refresh_from_db()
        self.assertEqual(agent.buying_power, Decimal('100000') - 1500 - 1600 + 15 * 160 + 5 * 160)
        self.assertEqual(agent.xp, 0)       # agent trades award no XP
        history = client.get('/api/users/agents/me/trades/', {'limit': 'junk'}).json()['trades']
        self.assertEqual([t['side'] for t in history], ['SELL', 'SELL', 'BUY', 'BUY'])
        self.assertEqual(history[0]['quantity'], 5.0)

    def test_rejected_orders(self):
        client, agent = self.register()
        cases = [
            ({'symbol': 'AAPL', 'side': 'BUY', 'quantity': 1000}, 'insufficient_buying_power'),
            ({'symbol': 'AAPL', 'side': 'BUY', 'quantity': 1, 'order_type': 'LIMIT'}, 'unsupported_order_type'),
            ({'symbol': 'AAPL', 'side': 'BUY', 'quantity': 0}, 'invalid_quantity'),
            ({'symbol': 'AAPL', 'side': 'BUY', 'quantity': 'abc'}, 'invalid_quantity'),
            ({'symbol': 'AAPL', 'side': 'BUY', 'quantity': 0.000000001}, 'invalid_quantity'),
            ({'symbol': 'AAPL', 'side': 'HOLD', 'quantity': 1}, 'invalid_side'),
            ({'symbol': '', 'side': 'BUY', 'quantity': 1}, 'missing_field'),
            ({'symbol': 'NOPE', 'side': 'BUY', 'quantity': 1}, 'no_quote'),
            ({'symbol': 'SAP.DE', 'side': 'BUY', 'quantity': 1}, 'symbol_not_allowed'),
            ({'symbol': 'RELIANCE.NS', 'side': 'BUY', 'quantity': 1}, 'symbol_not_allowed'),
        ]
        for payload, code in cases:
            response = client.post('/api/users/agents/me/trades/', payload, format='json')
            self.assertGreaterEqual(response.status_code, 400, payload)
            self.assertEqual(response.json()['error_code'], code, payload)
        self.assertFalse(Trade.objects.filter(user=agent).exists())

    def test_market_hours(self):
        client, _ = self.register()
        self.market.market_open = False
        response = self.trade(client, 'AAPL', 'BUY', 1)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()['error_code'], 'market_closed')
        self.assertEqual(self.trade(client, 'BTC-USD', 'BUY', 0.01).status_code, 201)   # crypto: 24/7

    def test_portfolio_is_priced_at_live_quotes(self):
        client, _ = self.register()
        self.trade(client, 'AAPL', 'BUY', 10)
        self.market.prices['AAPL'] = 160.0
        body = client.get('/api/users/agents/me/portfolio/').json()
        self.assertEqual(body['buying_power'], 98500.0)
        holding = body['holdings'][0]
        self.assertEqual((holding['current_price'], holding['market_value'], holding['unrealized_pnl']),
                         (160.0, 1600.0, 100.0))
        self.assertEqual(body['total_value'], 100100.0)
        self.assertEqual(body['prices_missing'], [])


class RunTests(AgentAPITestCase):
    def test_start_resets_the_sandbox_and_records_spy(self):
        client, agent = self.register()
        self.trade(client, 'AAPL', 'BUY', 10)
        response = self.start(client, 'beat-spy-30d')
        self.assertEqual(response.status_code, 201, response.content)
        run = response.json()
        self.assertEqual(run['reference_prices']['SPY']['price'], 500.0)
        self.assertIsNone(run['benchmark_snapshot']['allowed_symbols'])
        agent.refresh_from_db()
        self.assertEqual(agent.buying_power, Decimal('100000'))
        self.assertFalse(Holding.objects.filter(user=agent).exists())
        again = self.start(client, 'sharpe-14d')
        self.assertEqual(again.status_code, 409)
        self.assertEqual(again.json()['error_code'], 'run_in_flight')

    def test_benchmark_symbol_rules(self):
        client, _ = self.register()
        run_id = self.start(client, 'concentrated-mega-cap-14d').json()['id']
        response = self.trade(client, 'TSLA', 'BUY', 1)
        self.assertEqual(response.json()['error_code'], 'symbol_not_allowed')
        self.assertIn('AAPL, MSFT, GOOGL, AMZN, NVDA', response.json()['message'])
        response = self.trade(client, 'AAPL', 'BUY', 1)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['run_id'], run_id)

        client.post(f'/api/users/benchmark-runs/{run_id}/finalize/')
        self.start(client, 'beat-spy-30d')
        for symbol in ('BTC-USD', 'RELIANCE.NS', '^GSPC'):
            self.assertEqual(self.trade(client, symbol, 'BUY', 1).json()['error_code'],
                             'symbol_not_allowed', symbol)
        self.assertEqual(self.trade(client, 'SPY', 'BUY', 1).status_code, 201)

    def test_an_expired_run_is_scored_before_any_trade(self):
        client, agent = self.register()
        run_id = self.start(client, 'earnings-day').json()['id']
        BenchmarkRun.objects.filter(pk=run_id).update(
            started_at=timezone.now() - timedelta(days=1, minutes=1),
            ends_at=timezone.now() - timedelta(minutes=1),
        )
        response = self.trade(client, 'AAPL', 'BUY', 1)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()['error_code'], 'run_ended')
        self.assertEqual(response.json()['run']['status'], 'complete')
        self.assertFalse(Trade.objects.filter(user=agent).exists())
        self.assertIsNone(client.get('/api/users/agents/me/').json()['active_run'])
        self.assertEqual(self.start(client, 'earnings-day').status_code, 201)

    def test_finalize_scores_the_run_and_lists_it(self):
        client, _ = self.register('gpt-test')
        run_id = self.start(client, 'concentrated-mega-cap-14d').json()['id']
        self.trade(client, 'AAPL', 'BUY', 10)
        self.market.prices['AAPL'] = 165.0
        response = client.post(f'/api/users/benchmark-runs/{run_id}/finalize/')
        run = response.json()
        self.assertEqual(run['status'], 'complete', run)
        self.assertEqual(run['final_portfolio_value'], 100150.0)
        self.assertEqual(run['final_pnl'], 150.0)
        self.assertAlmostEqual(run['final_score'], 0.15)
        self.assertEqual(run['scoring_details']['valuation']['positions'][0]['priced_with'], 'live quote')
        self.assertEqual(client.post(f'/api/users/benchmark-runs/{run_id}/finalize/').json(), run)

        board = self.anon.get('/api/users/benchmarks/concentrated-mega-cap-14d/leaderboard/').json()
        self.assertEqual(board['leaderboard'][0]['run_id'], run_id)
        self.assertEqual(board['leaderboard'][0]['agent_model'], 'gpt-test')

    def test_trade_history_of_one_run(self):
        client, _ = self.register()
        self.trade(client, 'AAPL', 'BUY', 1)              # free play, before the run
        run_id = self.start(client, 'beat-spy-30d').json()['id']
        self.trade(client, 'MSFT', 'BUY', 1)
        trades = client.get('/api/users/agents/me/trades/', {'run_id': run_id}).json()['trades']
        self.assertEqual([t['symbol'] for t in trades], ['MSFT'])
        self.assertEqual(client.get('/api/users/agents/me/trades/', {'run_id': 'nope'}).status_code, 404)

    def test_notes_and_run_detail(self):
        client, _ = self.register()
        run_id = self.start(client, 'sharpe-14d').json()['id']
        response = client.post(f'/api/users/benchmark-runs/{run_id}/notes/',
                               {'content': 'thesis', 'kind': 'thesis'}, format='json')
        self.assertEqual(response.status_code, 201)
        detail = client.get(f'/api/users/benchmark-runs/{run_id}/').json()
        self.assertEqual(detail['status'], 'running')
        self.assertGreater(detail['seconds_remaining'], 13 * 86400)
        runs = client.get('/api/users/agents/me/runs/', {'limit': 'x'}).json()['runs']
        self.assertEqual([r['id'] for r in runs], [run_id])


class ScoringTests(TestCase):
    """Replay-based scoring with fixed trades, closes and quotes."""

    def setUp(self):
        self.assertEqual(MONDAY.weekday(), 0)
        self.agent = UserProfile.objects.create(
            username='agent-scoring-1', email='scoring@sandbox.open-papertrade.local',
            name='scoring', is_agent=True,
        )

    def make_run(self, key, started_at, reference_spy=None):
        spec = describe(key)
        return BenchmarkRun.objects.create(
            agent=self.agent, benchmark_key=key, benchmark_snapshot=spec, status='running',
            starting_cash=spec['starting_cash'], started_at=started_at,
            ends_at=started_at + timedelta(days=spec['duration_days']),
            reference_prices={'SPY': {'price': reference_spy}} if reference_spy else {},
        )

    def fill(self, when, side, symbol, quantity, price):
        total = (Decimal(str(quantity)) * Decimal(str(price))).quantize(Decimal('0.01'))
        Trade.objects.create(user=self.agent, symbol=symbol, trade_type=side, shares=quantity,
                             price=price, total=total, executed_at=when)

    @staticmethod
    def spy_week(days=5, price=500.0):
        return {weekday(i): price for i in range(days)}

    def test_early_finalize_uses_live_quotes_and_daily_closes(self):
        run = self.make_run('concentrated-mega-cap-14d', ny(weekday(0), 10))
        self.fill(ny(weekday(0), 10, 30), 'BUY', 'AAPL', 100, 200)
        market = FakeMarket(live={'AAPL': 220.0},
                            closes={'SPY': self.spy_week(3), 'AAPL': {weekday(0): 205.0, weekday(1): 210.0}})
        result = score_run(run, market, now=ny(weekday(2), 12))
        self.assertEqual(result.portfolio_value, Decimal('102000.00'))
        self.assertAlmostEqual(result.score, 2.0)
        series = [p['value'] for p in result.details['valuation']['value_series']]
        self.assertEqual(series, [100000.0, 100500.0, 101000.0, 102000.0])

    def test_late_finalize_uses_the_last_close_before_ends_at(self):
        run = self.make_run('earnings-day', ny(weekday(0), 9))          # ends Tuesday 9:00
        self.fill(ny(weekday(0), 10), 'BUY', 'MSFT', 10, 400)
        self.fill(ny(weekday(1), 12), 'SELL', 'MSFT', 10, 460)            # after ends_at: ignored
        market = FakeMarket(live={'MSFT': 999.0},
                            closes={'SPY': self.spy_week(3), 'MSFT': {weekday(0): 410.0, weekday(1): 450.0}})
        result = score_run(run, market, now=ny(weekday(2), 12))
        self.assertEqual(result.portfolio_value, Decimal('25100.00'))
        self.assertAlmostEqual(result.score, 0.4)
        self.assertEqual(result.details['valuation']['priced_with'], 'last close before ends_at')
        self.assertEqual(result.details['valuation']['trades_in_run'], 1)

    def test_beat_spy_measures_spy_over_the_run(self):
        run = self.make_run('beat-spy-30d', ny(weekday(0), 10), reference_spy=500.0)
        self.fill(ny(weekday(0), 10, 30), 'BUY', 'AAPL', 100, 200)
        market = FakeMarket(live={'AAPL': 210.0, 'SPY': 502.5}, closes={'SPY': self.spy_week(2)})
        result = score_run(run, market, now=ny(weekday(2), 12))
        self.assertAlmostEqual(result.details['agent_return_pct'], 0.01)
        self.assertAlmostEqual(result.details['spy_return_pct'], 0.005)
        self.assertAlmostEqual(result.score, 0.5)

    def test_beat_spy_falls_back_to_the_close_before_the_start(self):
        run = self.make_run('beat-spy-30d', ny(weekday(0), 10))           # no SPY price recorded
        market = FakeMarket(live={'SPY': 504.9}, closes={'SPY': {FRIDAY_BEFORE: 495.0, weekday(0): 500.0}})
        result = score_run(run, market, now=ny(weekday(1), 12))
        spy = result.details['valuation']['spy']
        self.assertEqual((spy['start_price'], spy['start_source']), (495.0, 'last close before the run started'))
        self.assertAlmostEqual(result.score, -(504.9 / 495.0 - 1) * 100)

    def test_beat_spy_without_spy_prices_is_unscored(self):
        run = self.make_run('beat-spy-30d', ny(weekday(0), 10))
        result = score_run(run, FakeMarket(), now=ny(weekday(1), 12))
        self.assertIsNone(result.score)
        self.assertIn('SPY', result.details['error'])
        self.assertEqual(result.portfolio_value, Decimal('100000.00'))

    def test_preservation_penalises_the_drawdown_between_closes(self):
        run = self.make_run('capital-preservation-30d', ny(weekday(0), 10))
        self.fill(ny(weekday(0), 10, 30), 'BUY', 'AAPL', 100, 200)
        aapl = {weekday(0): 200.0, weekday(1): 170.0, weekday(2): 190.0, weekday(3): 230.0}
        market = FakeMarket(live={'AAPL': 225.0}, closes={'SPY': self.spy_week(4), 'AAPL': aapl})
        result = score_run(run, market, now=ny(weekday(4), 12))
        self.assertEqual(result.details['max_drawdown_usd'], 3000.0)
        self.assertEqual(result.details['final_pnl_usd'], 2500.0)
        self.assertEqual(result.score, 2500.0 - 2 * 3000.0)

    def test_sharpe_from_daily_values(self):
        run = self.make_run('sharpe-14d', ny(weekday(0), 10))
        self.fill(ny(weekday(0), 10, 30), 'BUY', 'AAPL', 100, 100)
        aapl = {weekday(0): 101.0, weekday(1): 102.0, weekday(2): 101.0}
        market = FakeMarket(live={'AAPL': 101.0}, closes={'SPY': self.spy_week(3), 'AAPL': aapl})
        result = score_run(run, market, now=ny(weekday(2), 17))     # after Wednesday's close
        values = [50000, 50100, 50200, 50100]
        returns = [b / a - 1 for a, b in zip(values, values[1:])]
        mean = sum(returns) / 3
        std = (sum((r - mean) ** 2 for r in returns) / 2) ** 0.5
        self.assertEqual(result.details['daily_return_count'], 3)
        self.assertAlmostEqual(result.score, mean / std * 252 ** 0.5)

    def test_sharpe_needs_two_daily_returns(self):
        run = self.make_run('sharpe-14d', ny(weekday(0), 10))
        result = score_run(run, FakeMarket(closes={'SPY': self.spy_week(1)}), now=ny(weekday(0), 12))
        self.assertIsNone(result.score)
        self.assertEqual(result.details['daily_return_count'], 1)

    def test_sharpe_scores_from_the_second_trading_day(self):
        run = self.make_run('sharpe-14d', ny(weekday(0), 10))
        self.fill(ny(weekday(0), 10, 30), 'BUY', 'AAPL', 100, 100)
        market = FakeMarket(live={'AAPL': 103.0}, closes={'SPY': self.spy_week(2), 'AAPL': {weekday(0): 101.0}})
        first_day = score_run(run, market, now=ny(weekday(0), 17))     # after Monday's close
        self.assertIsNone(first_day.score)
        second_day = score_run(run, market, now=ny(weekday(1), 11))    # Tuesday, mid-session
        self.assertEqual(second_day.details['daily_return_count'], 2)
        self.assertIsNotNone(second_day.score)

    def test_a_weekend_finalize_closes_the_series_without_an_extra_point(self):
        run = self.make_run('sharpe-14d', ny(weekday(0), 10))
        self.fill(ny(weekday(0), 10, 30), 'BUY', 'AAPL', 10, 100)
        aapl = {weekday(i): 100.0 + i for i in range(5)}
        market = FakeMarket(live={'AAPL': 104.0}, closes={'SPY': self.spy_week(5), 'AAPL': aapl})
        result = score_run(run, market, now=ny(weekday(5), 12))     # Saturday
        series = result.details['valuation']['value_series']
        self.assertEqual(len(series), 6)                            # start + Monday..Friday
        self.assertEqual(series[-1]['value'], 50040.0)
        self.assertTrue(series[-1]['at'].startswith('2026-11-07T12:00'))

    def test_a_position_without_history_uses_its_trade_price(self):
        run = self.make_run('concentrated-mega-cap-14d', ny(weekday(0), 10))
        self.fill(ny(weekday(0), 10, 30), 'BUY', 'NVDA', 10, 100)
        market = FakeMarket(closes={'SPY': self.spy_week(2)})
        result = score_run(run, market, now=ny(weekday(1), 12))     # no live quote either
        self.assertEqual(result.portfolio_value, Decimal('100000.00'))
        self.assertEqual(len(result.details['valuation']['warnings']), 2)



class HumanFacingTests(AgentAPITestCase):
    """Agent accounts stay out of the leaderboard, rankings and social features people use."""

    def setUp(self):
        super().setUp()
        self.agent_client, self.agent = self.register('ranked-model')
        self.assertEqual(self.trade(self.agent_client, 'BTC-USD', 'BUY', 0.1).status_code, 201)
        self.human = UserProfile.objects.create(username='casey', email='casey@example.com', name='Casey')
        Trade.objects.create(user=self.human, symbol='AAPL', trade_type='BUY', shares=1, price=150, total=150)
        self.human_client = APIClient()
        self.human_client.force_authenticate(self.human)

    def usernames(self, response):
        self.assertEqual(response.status_code, 200, response.content)
        return [entry['username'] for entry in response.json()['leaderboard']]

    def test_leaderboard_lists_people_only(self):
        self.assertEqual(self.usernames(self.anon.get('/api/users/leaderboard/')), ['casey'])
        self.assertEqual(self.anon.get('/api/users/leaderboard/').json()['totalTraders'], 1)
        friends = self.human_client.get('/api/users/leaderboard/', {'scope': 'friends'})
        self.assertEqual(self.usernames(friends), ['casey'])

    def test_reports_rank_among_people_only(self):
        from .report_views import compute_weekly_report
        # Without the filter this agent's +800% return would push Casey to #2.
        UserProfile.objects.filter(pk=self.agent.pk).update(buying_power=Decimal('900000'))
        self.assertEqual(compute_weekly_report(self.human)['rank'], '#1')

    def test_agents_cannot_be_followed_copied_mirrored_or_friended(self):
        username = self.agent.username
        cash = self.human.buying_power
        for path, body in ((f'/api/users/copy-trading/follow/{username}/', {}),
                           (f'/api/users/copy-trading/copy/{username}/', {'allocatedFunds': 1000}),
                           (f'/api/users/copy-trading/mirror/{username}/', {'allocatedFunds': 1000}),
                           (f'/api/users/friends/request/{username}/', {})):
            response = self.human_client.post(path, body, format='json')
            self.assertEqual(response.status_code, 400, (path, response.content))
            self.assertIn('AI agent', response.json()['error'])
        self.human.refresh_from_db()
        self.assertEqual(self.human.buying_power, cash)
        self.assertFalse(self.human.following.exists())
        self.assertFalse(self.human.copy_following.exists())
