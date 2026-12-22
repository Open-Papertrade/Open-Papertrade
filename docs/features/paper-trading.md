# Paper Trading

<figure><img src="../.gitbook/assets/Adobe Express - paper-trading.gif" alt=""><figcaption></figcaption></figure>

## What it is

Paper Trading lets you run a virtual portfolio against **real market data**. Everything a real broker would let you do — buy, sell, watch, set alerts — but with zero financial risk.

## What you can do

* **Place market orders** — filled at once at a quote the server fetches; the price shown in the form is only an estimate. Quotes can be up to a minute old, and some exchanges' prices are delayed by Yahoo Finance itself.
* **Place limit orders** — queue an order that fills when the live price reaches your target, while the symbol's market is open.
* **View holdings** with unrealized P/L per position.
* **Track transaction history** — every buy and sell, including copied trades and the amount your account paid or received.
* **Maintain a watchlist** — track symbols you don't own yet.
* **Set price alerts** — get an email when a stock crosses a threshold.
* **Multi-currency support** — your cash is held in the currency you choose, and you can trade stocks priced in another one. See [Currencies](#currencies).

## How to use it

### Placing a trade

1. Sidebar → **Trade**.
2. Search for a symbol (autocomplete works across US stocks and crypto).
3. Pick **Buy** or **Sell**.
4. Enter quantity — the estimated cost updates live from the current quote.
5. Choose order type:
   * **Market** — fills immediately at the server's live price. Outside market hours (NYSE for US symbols, BSE for Indian ones, holidays included) the order is refused; crypto trades at any time.
   * **Limit** — set a target price. A buy sets the money aside; the background worker checks every minute and fills the order at the live price once it reaches your target. Orders that wait past their expiry are cancelled and the money is returned.
6. Confirm.

The trade is instantly reflected in your **Portfolio** and **History**.

Market indices such as the Sensex or the S&P 500 can be watched and charted but not bought. Buy a stock, or a fund that tracks the index.

### Currencies

Your cash (buying power, your starting balance, copy-trading allocations and money set aside for limit orders) is held in one currency: the one you pick in **Account → Currency**. Each stock is priced in its own currency.

* **Buying or selling in another currency** converts the amount at the current exchange rate. A US-dollar account that buys ₹6,678 of an Indian stock pays about $74. History shows both the amount in the stock's currency and what your account paid or received.
* **Limit orders** set aside the cost at your limit price, converted at the rate when you place the order. When the order fills, that money is released and the real cost is charged at the rate at that moment. If the rate has moved so far that you can no longer afford the order, it is cancelled and the money comes back.
* **Switching your account's currency** converts your cash, starting balance, pending limit-order money and copy-trading allocations at the current rate. Your account is worth the same before and after, and your return doesn't change. Holdings stay in their stocks' currencies.
* **Transfers to a friend** in another currency are converted when they are sent.
* **Rates** come from Open Exchange Rates or ExchangeRate-API when a key is set, then from the European Central Bank's daily rates (Frankfurter, no key needed), then from rates set in the admin. The trade screen shows the rate, where it came from and when it was published.
* **When no live rate can be had**, the app falls back to built-in rates for display only. Trades in another currency, limit-order fills in another currency and currency switches are paused until a live rate is back, because the built-in rates can be months old. Same-currency trades carry on as normal. A waiting limit order keeps waiting rather than being cancelled. A stock priced in a currency with no rate at all can't be traded.
* **The leaderboard's realized profit** is counted in US dollars for everyone, so accounts in different currencies compare fairly.

### Checking your portfolio

The dashboard and the account page show your **account value**: cash, money set aside for limit orders and copy trading, and holdings at current prices. Next to it is your **all-time return**, measured against what you started with plus any money added since.

Sidebar → **Portfolio** shows:

* **Holdings value** and today's change on what you hold. Shares bought today count from their buy price, not from yesterday's close, and shares sold today count up to their sale price, the way brokers report today's gain.
* **Unrealized gain** on what you hold now (sold positions are not in it).
* Buying power (virtual cash remaining).
* Holdings table with quantity, avg cost, current price, unrealized P/L.
* Sector breakdown pie chart.
* Historical value chart.

### Setting up price alerts

Sidebar → **Watchlist** → any symbol → **Alert** icon. Choose:

* Above / below threshold.

The background worker checks alerts every minute. When the price crosses, the alert is marked triggered (with the time and price) and turned off, and you get an email if price alert notifications are on in **Account** and the site's email is set up. Switch the alert back on to watch for the next crossing.

## Under the hood

* **Data**: Yahoo Finance for quotes, history and news. Finnhub, when a key is set, is used only for market open and closed status. Quotes are cached for `STOCK_CACHE_TTL` seconds (60 by default) in the shared cache, so every web process and the worker see the same prices.
* **Storage**: Django `Trade`, `Holding`, `PriceAlert`, `Watchlist` models. All backed by SQLite in dev, Postgres in prod.
* **Prices**: every fill uses a quote the server fetches at that moment. Prices sent by the browser are ignored.
* **Consistency**: market orders, limit fills and copied trades all go through one function (`apply_fill` in `backend/users/trading.py`), which locks the account row, so buying power and holdings can't go out of sync or be spent twice.
* **Currency conversion**: `backend/users/fx.py`. What an account pays is rounded up to the cent and what it receives is rounded down. Each `Trade` stores `total` in the stock's currency and `settled_amount` in the account's.
* **Background worker**: `python manage.py run_worker` fills limit orders, checks price alerts, runs delayed copy trades and records a daily portfolio snapshot. Run it next to the web server; see the README.

## Related

* [Charts & Technical Analysis](charts.md) — chart any symbol you own or watch.
* [Backtesting](backtesting.md) — test the strategy that led to your paper trades.
* [Copy Trading](copy-trading.md) — mirror the trades of others.
