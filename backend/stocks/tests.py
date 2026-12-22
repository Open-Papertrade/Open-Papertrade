"""Tests for the Yahoo provider's symbol handling and news. No network: Yahoo is faked."""
from unittest import mock

from datetime import date

from django.test import SimpleTestCase

from stocks.services.base_provider import StockQuote
from stocks.services.history_coverage import coverage
from stocks.services.yahoo_provider import YahooFinanceProvider, is_index_symbol


def quote_for(yahoo_symbol: str) -> StockQuote:
    return StockQuote(symbol=yahoo_symbol.lstrip('^'), price=100.0, change=0.0, change_percent=0.0,
                      high=100.0, low=100.0, open=100.0, previous_close=100.0,
                      asset_type='INDEX' if yahoo_symbol.startswith('^') else 'EQUITY')


class FakeResponse:
    def __init__(self, news):
        self.news = news

    def raise_for_status(self):
        pass

    def json(self):
        return {'news': self.news}


ARTICLE = {'title': 'Reliance posts results', 'link': 'https://example.com/a', 'publisher': 'Example Wire',
           'providerPublishTime': 1700000000, 'thumbnail': {'resolutions': [{'url': 'https://example.com/t.jpg'}]}}


class IndexSymbolTests(SimpleTestCase):
    def provider(self, listed):
        """A provider for which only the Yahoo tickers in `listed` exist. Records what it asked for."""
        provider = YahooFinanceProvider()
        provider.asked = []

        def fetch(yahoo_symbol):
            provider.asked.append(yahoo_symbol)
            return quote_for(yahoo_symbol) if yahoo_symbol in listed else None

        provider._try_fetch_quote = fetch
        return provider

    def test_an_index_is_found_without_its_caret(self):
        # The app shows "^BSESN" as "BSESN", then asks for "BSESN".
        provider = self.provider({'^BSESN'})
        quote = provider.get_quote('BSESN')
        self.assertEqual((quote.symbol, quote.asset_type), ('BSESN', 'INDEX'))
        self.assertEqual(provider.asked, ['^BSESN'])
        self.assertEqual(provider._yahoo_symbol('bsesn'), '^BSESN')

    def test_an_index_nobody_listed_is_tried_with_a_caret_last(self):
        provider = self.provider({'^CNX100'})
        quote = provider.get_quote('CNX100')
        self.assertEqual(quote.asset_type, 'INDEX')
        self.assertEqual(provider.asked[0], 'CNX100')            # stocks first
        self.assertEqual(provider.asked[-1], '^CNX100')
        self.assertEqual(provider._yahoo_symbol('CNX100'), '^CNX100')     # remembered for news and charts

    def test_a_stock_is_still_found_on_its_exchange(self):
        provider = self.provider({'SBIN.NS'})
        self.assertEqual(provider.get_quote('SBIN').symbol, 'SBIN.NS')
        self.assertIsNone(self.provider(set()).get_quote('NOPE'))

    def test_which_symbols_are_indices(self):
        for symbol in ('^GSPC', 'BSESN', 'nsei', 'SENSEX', 'NIFTY'):
            self.assertTrue(is_index_symbol(symbol), symbol)
        for symbol in ('SPY', 'AAPL', 'RELIANCE.NS', 'BTC-USD', ''):      # SPY is a fund: it can be bought
            self.assertFalse(is_index_symbol(symbol), symbol)


class NewsTests(SimpleTestCase):
    def news(self, symbol, responses, ticker_news=None):
        """get_news with Yahoo's search answering from `responses` ({query: articles or an Exception})."""
        provider = YahooFinanceProvider()
        asked = []

        def get(url, params, **kwargs):
            asked.append(params['q'])
            answer = responses.get(params['q'], [])
            if isinstance(answer, Exception):
                raise answer
            return FakeResponse(answer)

        def ticker(yahoo_symbol):
            if isinstance(ticker_news, Exception):
                raise ticker_news
            return ticker_news or []

        with mock.patch('stocks.services.yahoo_provider.requests.get', get), \
                mock.patch.object(provider, '_ticker_news', ticker):
            return provider.get_news(symbol), asked

    def test_news_comes_from_the_search_endpoint(self):
        articles, asked = self.news('AMD', {'AMD': [ARTICLE]})
        self.assertEqual(asked, ['AMD'])
        self.assertEqual(articles, [{
            'title': 'Reliance posts results', 'url': 'https://example.com/a', 'source': 'Example Wire',
            'publishedAt': '2023-11-14T22:13:20+00:00', 'thumbnail': 'https://example.com/t.jpg',
        }])

    def test_a_wider_search_keeps_only_articles_about_this_ticker(self):
        about_reliance = {**ARTICLE, 'relatedTickers': ['RELIANCE.BO', 'TCS.NS']}
        about_reliance_steel = {**ARTICLE, 'title': 'Steel mills', 'relatedTickers': ['RS', 'NUE']}
        articles, asked = self.news('RELIANCE.NS', {'RELIANCE': [about_reliance_steel, about_reliance, ARTICLE]})
        self.assertEqual(asked, ['RELIANCE.NS', 'RELIANCE'])
        self.assertEqual([a['title'] for a in articles], ['Reliance posts results'])

    def test_the_company_name_is_searched_when_the_ticker_finds_nothing(self):
        provider_names = {'INFY.NS': 'Infosys Limited'}
        with mock.patch.object(YahooFinanceProvider, '__init__', lambda self: self.__dict__.update(
                _symbol_cache={}, _names=provider_names)):
            articles, asked = self.news('INFY.NS', {'Infosys': [{**ARTICLE, 'relatedTickers': ['INFY']}]})
        self.assertEqual(asked, ['INFY.NS', 'INFY', 'Infosys'])
        self.assertEqual(len(articles), 1)

    def test_an_index_is_asked_for_by_its_yahoo_ticker(self):
        _, asked = self.news('BSESN', {'^BSESN': [ARTICLE]})
        self.assertEqual(asked, ['^BSESN'])

    def test_no_news_is_an_empty_list_not_a_failure(self):
        down = RuntimeError('*** YAHOO! FINANCE IS CURRENTLY DOWN! ***')
        self.assertEqual(self.news('AMD', {}, ticker_news=down)[0], [])        # search answered: nothing to show
        self.assertIsNone(self.news('AMD', {'AMD': down}, ticker_news=down)[0])  # every source failed
        fallback = [{'title': 'From the library', 'url': 'u', 'source': 's', 'publishedAt': '', 'thumbnail': ''}]
        self.assertEqual(self.news('AMD', {'AMD': down}, ticker_news=fallback)[0], fallback)

    def test_articles_without_a_title_or_link_are_dropped(self):
        articles, _ = self.news('AMD', {'AMD': [{'title': 'No link'}, {**ARTICLE, 'providerPublishTime': 'soon'}]})
        self.assertEqual([a['publishedAt'] for a in articles], [''])


class HistoryCoverageTests(SimpleTestCase):
    """A recent listing has no long-range chart; the endpoint says so instead of stretching a few bars."""

    TODAY = date(2026, 12, 21)

    def test_long_history_covers_every_range(self):
        for r in ('1M', '6M', '1Y', '5Y'):
            self.assertEqual(coverage(r, '2021-12-20', self.TODAY, lambda: None), {'complete': True}, r)

    def test_weekends_and_weekly_bars_still_count(self):
        # A 1-month range starting on a Monday after a weekend, and a 5-year weekly series
        # whose first bar is dated a few days after the range's start.
        self.assertTrue(coverage('1M', '2026-11-23', self.TODAY, lambda: None)['complete'])
        self.assertTrue(coverage('5Y', '2021-12-27', self.TODAY, lambda: None)['complete'])

    def test_recent_listing(self):
        # Jio Platforms: weekly bars from Monday 26 Oct, first trading day 28 Oct 2026.
        lookups = []
        result = coverage('5Y', '2026-10-26', self.TODAY, lambda: lookups.append(1) or '2026-10-28')
        self.assertEqual(result, {'complete': False, 'firstDate': '2026-10-28',
                                  'availableRanges': ['1D', '1W', '1M']})
        self.assertEqual(lookups, [1])

    def test_lookup_only_when_needed(self):
        def fail():
            raise AssertionError('looked up')
        coverage('1M', '2026-11-21', self.TODAY, fail)
        coverage('1D', None, self.TODAY, fail)

    def test_gap_in_data_is_not_a_listing_date(self):
        # Daily data going back years while this range starts late: report this range's start.
        result = coverage('5Y', '2025-06-02', self.TODAY, lambda: '2010-01-04')
        self.assertFalse(result['complete'])
        self.assertEqual(result['firstDate'], '2025-06-02')

    def test_endpoint_reports_coverage(self):
        from rest_framework.test import APIRequestFactory
        from stocks.services.base_provider import HistoricalBar
        from stocks.services.stock_service import HistoricalDataResult
        from stocks.views import StockHistoryView

        bars = [HistoricalBar(time='2026-10-26', open=1358, high=1489.7, low=1357, close=1431.3, volume=1),
                HistoricalBar(time='2026-11-02', open=1465, high=1475, low=1388.1, close=1421.7, volume=1)]
        service = mock.Mock()
        service.get_historical_data.return_value = HistoricalDataResult(
            bars=bars, success=True, symbol='JPL.NS', period='5y', interval='1wk')
        service.first_trade_date.return_value = '2026-10-28'
        request = APIRequestFactory().get('/api/stocks/history/JPL.NS/', {'range': '5Y'})
        with mock.patch('stocks.views.get_stock_service', return_value=service), \
                mock.patch('stocks.views.timezone.localdate', return_value=self.TODAY):
            response = StockHistoryView.as_view(authentication_classes=[])(request, symbol='JPL.NS')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['count'], 2)
        self.assertEqual(response.data['coverage']['firstDate'], '2026-10-28')
        self.assertFalse(response.data['coverage']['complete'])
