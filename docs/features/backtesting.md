# Backtesting

<figure><img src="../.gitbook/assets/Adobe Express - backtesting.gif" alt=""><figcaption></figcaption></figure>

## What it is

A strategy backtesting engine — build a trading rule, run it against historical market data, and see how it would have performed. Full performance metrics, equity curve, and trade-by-trade log.

## What you can do

* **Define a strategy**: indicators, entry and exit rules, position sizing, a stop-loss and a take-profit.
* **Pick a symbol and a date range**: any daily history Yahoo Finance has. One symbol per run.
* **Set trading costs**: a commission per fill and slippage, both in percent. The defaults are 0.1% and 0.05%.
* **Run the backtest**: the engine walks the daily bars in order. A signal read on a day's close fills at the next day's open.
* **See the results**: equity curve, drawdown, monthly returns, Sharpe and Sortino ratios, win rate, profit factor, the commission paid, a buy-and-hold comparison and a log of every trade.
* **Save strategies and runs**: past runs stay in the **Results** tab.

## How to use it

### Creating a strategy

1. Sidebar → **Backtesting** → **New Strategy**.
2. Give it a name.
3. Add entry conditions:
   * e.g., "Buy when RSI(14) < 30".
4. Add exit conditions:
   * e.g., "Sell when RSI(14) > 70" or "Stop-loss at -5%".
5. Set position sizing, risk limits and, under **Advanced Settings**, the commission and slippage.
6. Save.

### Running a backtest

1. Select the strategy.
2. Pick a symbol and date range.
3. Click **Run**.
4. Wait for the equity curve, metrics, and trade log to populate. If the price history can't be loaded, the run says so instead of showing an empty result.

### How fills work

* **Signals fill at the next open.** Rules are checked on each day's close, so the earliest a real trader could act is the next morning. Filling on the same close would use a price nobody could have traded at.
* **Stops and take-profits fill during the day** when the bar's range reaches them. If the price opens past a stop (a gap), the fill is at the open, not at the stop.
* **Every fill pays the commission.** Entries, signal exits and stops also pay the slippage; take-profits, being limit orders, don't.
* **Buy and hold** buys at the first open and sells at the last close with the same costs, so the comparison is like for like.
* **Runs saved before these rules** filled on the signal's close, paid no costs and didn't measure buy and hold. The results page marks them; run them again for a comparable figure.

### Interpreting the results

| Metric                | What to look for                                                 |
| --------------------- | ---------------------------------------------------------------- |
| **Total return**      | Absolute % over the window                                       |
| **CAGR**              | Annualized — comparable across timeframes                        |
| **Max drawdown**      | Worst peak-to-trough loss — pain tolerance                       |
| **Sharpe ratio**      | Return per unit of volatility — > 1.0 is decent                  |
| **Win rate**          | % of trades profitable ("No trades" when there were none)        |
| **Avg P/L per trade** | Small edge × many trades > large edge × few trades?              |
| **Trade count**       | Statistical significance — < 30 trades is anecdote, not evidence |

## Under the hood

* **Engine**: pure Python, no external backtesting framework — see `backend/stocks/services/` for the historical data provider and `backend/users/backtesting/` for the strategy runner.
* **Data**: daily bars from Yahoo Finance.
* **Starting capital**: between 100 and 1,000,000,000, in the stock's own currency (rupees for an NSE stock).
* **Recent listings**: a stock that listed after the chosen start date is tested from its first trading day, and the results page says so. Fewer than 10 trading days in the range is refused with the reason.
* **Storage**: `Strategy` and `Backtest` models persist your work between sessions.

## Related

* [Charts](charts.md) — visually inspect price action before codifying it.
* [Paper Trading](paper-trading.md) — deploy a validated strategy against live data.
* [AI Coach](ai-coach.md) — analyze the trades your strategies produced.
