# Charts & Technical Analysis



<figure><img src="../.gitbook/assets/chart-analysis (2)_compressed.gif" alt=""><figcaption></figcaption></figure>

## What it is

Interactive, TradingView-style candlestick charts with drawing tools, technical indicators, and pattern detection — all driven by real market data.

## What you can do

* **Chart any symbol** — stocks, ETFs, crypto (with fallback provider support).
* **Pick a range**: 1D, 1W, 1M, 6M, 1Y or 5Y.
* **Overlay indicators**: moving averages (20, 50, 200), exponential averages (9, 21), Bollinger Bands, VWAP, volume, RSI, MACD, stochastic, ATR and on-balance volume.
* **Find chart patterns**: double tops and bottoms, head and shoulders (and inverse), and ascending, descending and symmetrical triangles.
* **Draw on the chart**: trendlines, horizontal levels, rectangles and Fibonacci retracements.
* **Compare symbols** on one chart, set price alerts from it, and replay history bar by bar.
* **See your own model's buy and sell chances** on the chart. See [Model Signals](model-signals.md).

## How to use it

### Opening a chart

1. Sidebar → **Charts** (or click any symbol in Portfolio / Watchlist).
2. Pick a range from the top bar.
3. Click **Indicators** to overlay any combination.
4. Drag / draw tools from the left sidebar.

### Patterns

Click **Patterns** to scan the bars on screen. Each pattern found shows its dates and what was measured, for example "Tops 0.8% apart, with a 5.1% dip between". There is no confidence score: the rules are simple shape checks, so a score would suggest more certainty than they have. Patterns describe the past and don't predict what happens next.

If a price history, a compared symbol or the news doesn't load, the chart says so and offers to try again rather than showing an empty chart.

### Recent listings

A range that reaches back before a stock's first trading day isn't drawn. Jio Platforms (JPL.NS) listed in October 2026, so its 5-year chart says "No 5-year chart for JPL.NS" and when its prices start, instead of stretching a few weekly bars across five years. You can switch to the longest range its history fills, or choose **Show since** to see the prices there are, marked with their start date. The trade page's chart does the same.

The price above the chart is in the stock's own currency (rupees for an NSE stock), matching the chart's axis.

## Under the hood

* **Rendering**: `lightweight-charts` from TradingView (open-source, no key required).
* **Indicators**: computed locally in `frontend-ui/src/lib/indicators.ts` — no server round-trip per indicator.
* **Pattern detection**: `frontend-ui/src/lib/patterns.ts` runs shape rules in the browser. Its tests are in `frontend-ui/src/lib/__tests__/`.

## Related

* [Paper Trading](paper-trading.md) — place a trade based on what the chart shows you.
* [Backtesting](backtesting.md) — codify a chart pattern into a testable strategy.
* [Model Signals](model-signals.md): connect a model of your own to the chart.
