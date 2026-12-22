"""
Tests for connecting an AI model and for the buy/sell chances it gives.

No model is ever called: the provider is replaced by FakeModel, which returns
a canned answer and records what it was asked.
"""
import os
from datetime import date, timedelta
from decimal import Decimal
from types import SimpleNamespace
from unittest import mock

from django.core.cache import cache
from django.test import SimpleTestCase, override_settings

from . import jobs, signal_views
from .model_connection import ModelConnectionError, decrypt_key, provider_for, readable_error
from .models import ModelConnection, ModelSignal
from .signals import SignalError, base_rate, parse_answer, price_features, resolve_signals, track_record
from .test_trading import PeopleTestCase

D = Decimal
KEY = 'sk-or-v1-secret-key-9f3a'
FIRST_DAY = date(2026, 1, 1)


class FakeModel:
    """Stands in for a provider client. `answer` is the reply text, or an Exception to raise."""

    def __init__(self, answer='{"buy_chance": 62, "confidence": "medium", "reasons": ["Above its 50-day average"]}'):
        self.answer = answer
        self.calls = []

    def complete(self, messages, **kwargs):
        self.calls.append({'prompt': list(messages)[0].content, **kwargs})
        if isinstance(self.answer, Exception):
            raise self.answer
        return SimpleNamespace(text=self.answer)


class SignalTestCase(PeopleTestCase):
    def setUp(self):
        super().setUp()
        cache.clear()
        self.casey, self.client_ = self.person('casey')
        self.set_history('AAPL', [100 + day * 0.2 for day in range(120)])

    def set_history(self, symbol, closes):
        """Daily closes for consecutive days starting on FIRST_DAY."""
        self.market.closes[symbol] = {FIRST_DAY + timedelta(days=i): c for i, c in enumerate(closes)}
        self.market.prices[symbol] = closes[-1]

    def connect(self, client=None, **body):
        body = {'provider': 'openrouter', 'model': 'openai/gpt-4o-mini', 'apiKey': KEY, **body}
        return (client or self.client_).put('/api/users/model/', body, format='json')

    def use_model(self, model: FakeModel) -> FakeModel:
        patcher = mock.patch('users.signals.provider_for', return_value=model)
        patcher.start()
        self.addCleanup(patcher.stop)
        return model

    def ask(self, symbol='AAPL', client=None, **body):
        return (client or self.client_).post('/api/users/signals/', {'symbol': symbol, **body}, format='json')


class ModelConnectionTests(SignalTestCase):
    def test_connecting_stores_the_key_encrypted_and_never_returns_it(self):
        response = self.connect()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertNotIn(KEY, response.content.decode())
        connection = response.json()['connection']
        self.assertEqual((connection['provider'], connection['model']), ('openrouter', 'openai/gpt-4o-mini'))
        self.assertEqual((connection['hasKey'], connection['keyHint']), (True, '9f3a'))

        stored = ModelConnection.objects.get(user=self.casey)
        self.assertNotIn(KEY, stored.api_key_encrypted)
        self.assertEqual(decrypt_key(stored.api_key_encrypted), KEY)
        self.assertNotIn(KEY, self.client_.get('/api/users/model/').content.decode())

    def test_the_model_can_change_without_typing_the_key_again(self):
        self.connect()
        for body in ({'model': 'anthropic/claude', 'apiKey': ''}, {'model': 'meta/llama'}):
            response = self.client_.put('/api/users/model/', {'provider': 'openrouter', **body}, format='json')
            self.assertEqual(response.status_code, 200, response.content)
        stored = ModelConnection.objects.get(user=self.casey)
        self.assertEqual((stored.model, decrypt_key(stored.api_key_encrypted)), ('meta/llama', KEY))

    def test_a_different_provider_needs_its_own_key(self):
        self.connect()
        response = self.client_.put('/api/users/model/', {'provider': 'anthropic', 'model': 'claude-sonnet-5-5'},
                                    format='json')
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn('Anthropic API key', response.json()['error'])
        self.assertEqual(ModelConnection.objects.get(user=self.casey).provider, 'openrouter')

    def test_bad_connections_are_refused(self):
        for body, error in (({'provider': 'skynet'}, 'listed providers'), ({'model': '  '}, 'name of the model'),
                            ({'apiKey': ''}, 'API key'), ({'apiKey': 'k' * 501}, 'too long')):
            response = self.connect(**body)
            self.assertEqual(response.status_code, 400, body)
            self.assertIn(error, response.json()['error'])
        self.assertFalse(ModelConnection.objects.exists())

    def test_disconnecting_removes_the_key(self):
        self.connect()
        response = self.client_.delete('/api/users/model/')
        self.assertEqual(response.json()['connection'], None)
        self.assertFalse(ModelConnection.objects.exists())

    @override_settings(DEBUG=False)
    def test_local_models_are_only_offered_where_they_are_allowed(self):
        with mock.patch.dict(os.environ, {'ALLOW_LOCAL_MODELS': ''}):
            offered = [p['id'] for p in self.client_.get('/api/users/model/').json()['providers']]
            self.assertEqual(offered, ['openrouter', 'anthropic', 'openai', 'mistral'])
            response = self.connect(provider='ollama', model='llama3.1:8b', apiKey='', baseUrl='http://10.0.0.5:11434')
            self.assertEqual(response.status_code, 400, response.content)

        with mock.patch.dict(os.environ, {'ALLOW_LOCAL_MODELS': 'true'}):
            offered = [p['id'] for p in self.client_.get('/api/users/model/').json()['providers']]
            self.assertEqual(offered[-2:], ['ollama', 'local'])
            self.assertEqual(self.connect(provider='ollama', model='llama3.1:8b', apiKey='',
                                          baseUrl='file:///etc/passwd').status_code, 400)
            response = self.connect(provider='ollama', model='llama3.1:8b', apiKey='')
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(response.json()['connection']['baseUrl'], 'http://localhost:11434')
            client = provider_for(ModelConnection.objects.get(user=self.casey))
            self.assertEqual((client.base_url, client.model), ('http://localhost:11434', 'llama3.1:8b'))

        # Allowed when it was saved, not allowed now: it can no longer be used.
        with mock.patch.dict(os.environ, {'ALLOW_LOCAL_MODELS': ''}), self.assertRaises(ModelConnectionError):
            provider_for(ModelConnection.objects.get(user=self.casey))

    def test_the_persons_key_is_used_never_the_servers(self):
        self.connect()
        with mock.patch.dict(os.environ, {'OPENROUTER_API_KEY': 'the-servers-key'}):
            client = provider_for(ModelConnection.objects.get(user=self.casey))
        self.assertEqual((client.api_key, client.model), (KEY, 'openai/gpt-4o-mini'))
        # One attempt and a short wait to connect, so an unreachable provider fails in seconds, not minutes.
        options = client.client_options()
        self.assertEqual((options['max_retries'], options['timeout'].connect, options['timeout'].read), (0, 8.0, 60))

    def test_other_uses_of_a_provider_keep_the_librarys_defaults(self):
        from filings.services.llm.openrouter_provider import OpenRouterProvider
        self.assertEqual(OpenRouterProvider(api_key='k', model='m').client_options(), {})

    def test_a_key_that_can_no_longer_be_read_asks_for_it_again(self):
        self.connect()
        with override_settings(SECRET_KEY='a-different-secret'), self.assertRaises(ModelConnectionError) as raised:
            provider_for(ModelConnection.objects.get(user=self.casey))
        self.assertIn('Enter it again', str(raised.exception))

    def test_provider_errors_are_explained_without_the_key(self):
        self.connect()
        connection = ModelConnection.objects.get(user=self.casey)
        for raw, expected in ((f'Error code: 401 - invalid api key {KEY}', 'did not accept the API key'),
                              ('Error code: 404 - model not found', 'does not know the model'),
                              ('Error code: 429 - rate limit exceeded', 'rate limit'),
                              ('Connection refused', 'Could not reach'),
                              (f'something odd happened with {KEY}', 'returned an error: something odd')):
            message = readable_error(RuntimeError(raw), connection)
            self.assertIn(expected, message)
            self.assertNotIn(KEY, message)

    def test_testing_a_connection(self):
        self.assertEqual(self.client_.post('/api/users/model/test/').status_code, 400)       # nothing connected
        self.connect()
        self.use_model(FakeModel('ready'))
        self.assertEqual(self.client_.post('/api/users/model/test/').json(), {'ok': True, 'reply': 'ready'})

    def test_a_failed_test_says_why(self):
        self.connect()
        self.use_model(FakeModel(RuntimeError('Error code: 401 - Unauthorized')))
        response = self.client_.post('/api/users/model/test/')
        self.assertEqual(response.status_code, 502, response.content)
        self.assertIn('did not accept the API key', response.json()['error'])


class ModelSignalTests(SignalTestCase):
    def setUp(self):
        super().setUp()
        self.connect()

    def test_asking_gives_buy_and_sell_chances_that_add_to_100(self):
        model = self.use_model(FakeModel(
            'Here you go:\n```json\n{"buy_chance": 62, "confidence": "medium", '
            '"reasons": ["Above its 50-day average", "Steady climb"]}\n```'))
        response = self.ask(horizon=5)
        self.assertEqual(response.status_code, 200, response.content)
        body = response.json()
        signal = body['signal']
        self.assertEqual((signal['buyChance'], signal['sellChance']), (62, 38))
        self.assertEqual((signal['confidence'], signal['reasons']),
                         ('medium', ['Above its 50-day average', 'Steady climb']))
        self.assertEqual((signal['horizonDays'], signal['model'], signal['resolved']), (5, 'openai/gpt-4o-mini', False))
        # The series rises every day, so it rose over every past 5-day stretch.
        self.assertEqual(signal['baseRate'], 100)
        self.assertEqual((signal['price'], signal['asOf']), (123.8, '2026-04-30'))
        self.assertEqual((body['connected'], body['model']), (True, 'openai/gpt-4o-mini'))

        prompt = model.calls[0]['prompt']
        self.assertIn('Symbol: AAPL', prompt)
        self.assertIn('after the next 5 trading days', prompt)
        self.assertIn('"rsi_14"', prompt)
        self.assertIn('JSON object', model.calls[0]['system'])

    def test_a_recent_answer_is_shown_again_instead_of_asking_twice(self):
        model = self.use_model(FakeModel())
        first = self.ask().json()['signal']['id']
        self.assertEqual(self.ask().json()['signal']['id'], first)
        self.assertEqual(len(model.calls), 1)

        self.assertNotEqual(self.ask(refresh=True).json()['signal']['id'], first)     # asked for a new one
        self.ask(horizon=20)                                                          # a different question
        self.assertEqual(len(model.calls), 3)
        # A different model is a different opinion.
        self.connect(model='another/model', apiKey='')
        self.ask()
        self.assertEqual(len(model.calls), 4)

    def test_headlines_are_passed_as_information(self):
        self.market.get_news = lambda symbol: [{'title': 'Apple unveils new chip'}, {'title': ''}]
        model = self.use_model(FakeModel())
        self.ask()
        self.assertIn('Recent headlines (information only):\n- Apple unveils new chip', model.calls[0]['prompt'])

    def test_what_stops_a_question(self):
        model = self.use_model(FakeModel())
        self.set_history('NEWCO', [10.0] * 12)
        for body, status_code, code in (({'symbol': 'AAPL', 'horizon': 3}, 400, 'invalid'),
                                        ({'symbol': ''}, 400, 'invalid'),
                                        ({'symbol': 'NEWCO'}, 400, 'no_history'),
                                        ({'symbol': 'NOPE'}, 400, 'no_history')):
            response = self.client_.post('/api/users/signals/', body, format='json')
            self.assertEqual((response.status_code, response.json()['code']), (status_code, code), body)
        self.assertEqual(model.calls, [])

        _, stranger = self.person('stranger')
        response = self.ask(client=stranger)
        self.assertEqual((response.status_code, response.json()['code']), (400, 'no_model'))
        self.assertFalse(ModelSignal.objects.exists())

    def test_an_answer_that_cannot_be_read_stores_nothing(self):
        self.use_model(FakeModel('I think it will probably go up.'))
        response = self.ask()
        self.assertEqual((response.status_code, response.json()['code']), (502, 'unreadable_answer'))
        self.assertFalse(ModelSignal.objects.exists())

    def test_a_provider_failure_is_reported_without_the_key(self):
        self.use_model(FakeModel(RuntimeError(f'Error code: 500 - upstream said {KEY}')))
        with self.assertLogs('users.signals', level='WARNING') as logs:
            response = self.ask()
        self.assertNotIn(KEY, '\n'.join(logs.output))
        self.assertIn('***', '\n'.join(logs.output))
        self.assertNotIn(KEY, response.content.decode())

        self.use_model(FakeModel(RuntimeError(f'Error code: 401 - bad key {KEY}')))
        with self.assertLogs('users.signals', level='WARNING'):
            response = self.ask()
        self.assertEqual((response.status_code, response.json()['code']), (502, 'model_error'))
        self.assertIn('did not accept the API key', response.json()['error'])
        self.assertNotIn(KEY, response.content.decode())

    def test_questions_are_limited_per_hour(self):
        self.use_model(FakeModel())
        with mock.patch.object(signal_views, 'ASKS_PER_HOUR', 2):
            self.assertEqual(self.ask(refresh=True).status_code, 200)
            self.assertEqual(self.ask(refresh=True).status_code, 200)
            self.assertEqual(self.ask(refresh=True).status_code, 429)

    def test_reading_shows_only_your_own_latest_answer(self):
        self.use_model(FakeModel())
        asked = self.ask().json()['signal']['id']
        read = self.client_.get('/api/users/signals/?symbol=aapl&horizon=5').json()
        self.assertEqual(read['signal']['id'], asked)
        self.assertEqual(self.client_.get('/api/users/signals/?symbol=AAPL&horizon=20').json()['signal'], None)
        self.assertEqual(self.client_.get('/api/users/signals/?symbol=AAPL&horizon=7').status_code, 400)

        _, stranger = self.person('stranger')
        theirs = stranger.get('/api/users/signals/?symbol=AAPL&horizon=5').json()
        self.assertEqual((theirs['signal'], theirs['connected']), (None, False))


class SignalOutcomeTests(SignalTestCase):
    """Each answer is checked against the real price once its trading days have passed."""

    def signal(self, buy_chance, horizon_days=5, symbol='AAPL') -> ModelSignal:
        closes = self.market.closes[symbol]
        as_of = max(closes)
        return ModelSignal.objects.create(
            user=self.casey, symbol=symbol, horizon_days=horizon_days, buy_chance=buy_chance,
            price=D(str(closes[as_of])), as_of=as_of, provider='openrouter', model='openai/gpt-4o-mini')

    def add_days(self, closes, symbol='AAPL'):
        last = max(self.market.closes[symbol])
        for i, close in enumerate(closes, start=1):
            self.market.closes[symbol][last + timedelta(days=i)] = close

    def now(self, days_later):
        from django.utils import timezone
        return timezone.make_aware(timezone.datetime(2026, 4, 30, 12)) + timedelta(days=days_later)

    def test_an_answer_waits_until_enough_trading_days_have_closed(self):
        signal = self.signal(62)
        self.add_days([125, 126, 127, 128])                       # four of the five days
        self.assertEqual(resolve_signals(now=self.now(10)), 0)
        signal.refresh_from_db()
        self.assertEqual((signal.resolved_at, signal.went_up), (None, None))

        self.add_days([121, 500])                                 # the fifth day closes lower; later days don't count
        self.assertEqual(resolve_signals(now=self.now(10)), 1)
        signal.refresh_from_db()
        self.assertEqual((signal.price_after, signal.went_up, signal.called_it), (D('121'), False, False))
        self.assertEqual(resolve_signals(now=self.now(10)), 0)    # settled once

    def test_a_day_that_is_still_trading_does_not_settle_an_answer(self):
        signal = self.signal(62)
        self.add_days([125, 126, 127, 128, 90])                   # the fifth bar is dated 5 May
        self.assertEqual(resolve_signals(now=self.now(5)), 0)     # it is 5 May: 90 is not a close yet
        self.market.closes['AAPL'][date(2026, 5, 5)] = 131
        self.assertEqual(resolve_signals(now=self.now(6)), 1)
        signal.refresh_from_db()
        self.assertEqual((signal.price_after, signal.went_up), (D('131'), True))

    def test_the_track_record_counts_the_side_the_model_favoured(self):
        favoured_up, favoured_down, coin_flip = self.signal(70), self.signal(30), self.signal(50)
        waiting = self.signal(60, horizon_days=20)
        self.add_days([130] * 5)                                  # it rose
        self.assertEqual(jobs.check_model_signals(now=self.now(8)), {'checked': 3})
        self.assertEqual(jobs.check_model_signals(now=self.now(8)), {})
        for signal, called_it in ((favoured_up, True), (favoured_down, False), (coin_flip, None), (waiting, None)):
            signal.refresh_from_db()
            self.assertEqual(signal.called_it, called_it)
        self.assertEqual(track_record(self.casey), {'checked': 2, 'right': 1, 'waiting': 1})

    def test_reading_an_answer_settles_it_without_the_worker(self):
        self.signal(62)
        self.add_days([130] * 5)
        with mock.patch('users.signals.timezone.now', return_value=self.now(8)):
            body = self.client_.get('/api/users/signals/?symbol=AAPL&horizon=5').json()
        self.assertEqual((body['signal']['resolved'], body['signal']['wentUp'], body['signal']['calledIt']),
                         (True, True, True))
        self.assertEqual(body['trackRecord'], {'checked': 1, 'right': 1, 'waiting': 0})

    def test_a_settled_answer_is_not_reused_as_the_current_one(self):
        self.connect()
        model = self.use_model(FakeModel())
        first = self.ask().json()['signal']['id']
        ModelSignal.objects.filter(pk=first).update(resolved_at=self.now(0), went_up=True)
        self.assertNotEqual(self.ask().json()['signal']['id'], first)
        self.assertEqual(len(model.calls), 2)


class SignalMathTests(SimpleTestCase):
    def bars(self, closes):
        return [SimpleNamespace(time=(FIRST_DAY + timedelta(days=i)).isoformat(), close=c, volume=1000 + i)
                for i, c in enumerate(closes)]

    def test_reading_the_models_answer(self):
        self.assertEqual(parse_answer('{"buy_chance": 0.62}'),
                         {'buy_chance': 62, 'confidence': 'low', 'reasons': []})          # a fraction
        self.assertEqual(parse_answer('{"buy_chance": 150, "confidence": "HIGH"}')['buy_chance'], 99)
        self.assertEqual(parse_answer('{"buy_chance": -5}')['buy_chance'], 1)
        self.assertEqual(parse_answer('{"buy_chance": "57", "confidence": "certain"}'),
                         {'buy_chance': 57, 'confidence': 'low', 'reasons': []})
        long = parse_answer('{"buy_chance": 40, "reasons": ["a", "", "b", "c", "d", "%s"]}' % ('x' * 300))
        self.assertEqual(long['reasons'], ['a', 'b', 'c'])
        for unreadable in ('', 'up, probably', '{"sell_chance": 40}', '{"buy_chance": "high"}', '{broken',
                           '{"buy_chance": NaN}', '[62]'):
            with self.subTest(text=unreadable), self.assertRaises(SignalError):
                parse_answer(unreadable)

    def test_how_often_it_rose(self):
        self.assertEqual(base_rate([float(i) for i in range(1, 60)], 5), 100)
        self.assertEqual(base_rate([float(i) for i in range(60, 1, -1)], 5), 0)
        self.assertEqual(base_rate([1.0, 2.0] * 30, 1), 51)       # 30 rises in 59 one-day steps
        self.assertIsNone(base_rate([1.0] * 10, 5))               # too little history to say

    def test_the_figures_the_model_is_shown(self):
        closes = [100.0] * 100 + [110.0]
        features = price_features(self.bars(closes), 5)
        self.assertEqual((features['last_close'], features['as_of']), (110.0, '2026-04-11'))
        self.assertEqual(features['change_pct']['1_day'], 10.0)
        self.assertEqual(features['vs_moving_average_pct']['20_day'], 9.45)      # the 20-day average is 100.5
        self.assertNotIn('200_day', features['vs_moving_average_pct'])           # not 200 days of history
        self.assertEqual(features['rsi_14'], 100.0)
        self.assertEqual(features['range_52_week'], {'below_high_pct': 0.0, 'above_low_pct': 10.0})
        self.assertEqual(len(features['last_20_closes']), 20)
