# API Reference

Every REST endpoint in the app. Base URL: `http://localhost:8000/api/` in dev.

Auth: most endpoints require the `access_token` cookie (issued on login). Public endpoints are marked `AllowAny`.

## Auth

### `POST /auth/signup/`
Create a new user account.

### `POST /auth/login/`
Log in with email + password. Issues `access_token` and `refresh_token` cookies. With two-factor sign-in on, it returns a short-lived token that only `POST /auth/2fa/verify/` accepts; no other endpoint takes it. Too many wrong passwords for one account or from one address returns `429` with `{"error", "code": "locked", "retryAfter"}` and a `Retry-After` header (see `LOGIN_*` in the environment reference).

### `POST /auth/refresh/`
Rotate the access token.

### `POST /auth/logout/`
Clear the auth cookies.

### `GET /auth/me/`
Current user profile.

### `POST /auth/verify-email/`
Verify email with the token from the email link. Only a hash of each link token is stored.

### `POST /auth/2fa/verify/`
Verify a TOTP 2FA code during login. Each code works once, and wrong codes count towards the same lock as wrong passwords.

### `POST /auth/forgot-password/` + `POST /auth/reset-password/`
Password reset flow. The reset token is stored hashed and expires after an hour.

## Stocks & market data

### `GET /stocks/quote/<symbol>/`
Quote for a symbol, from Yahoo Finance, cached for `STOCK_CACHE_TTL` seconds (some exchanges are delayed at the source).

### `POST /stocks/quotes/`
Bulk quotes. Body: `{"symbols": ["AAPL", "NVDA", ...]}`.

### `GET /stocks/search/?q=<query>`
Symbol search across US stocks + crypto.

### `GET /stocks/profile/<symbol>/`
Company profile / metadata.

### `GET /stocks/popular/`
Trending / most-active symbols.

### `GET /stocks/crypto/`
Crypto quotes.

### `GET /stocks/history/<symbol>/?range=1M`
Price bars for `1D`, `1W`, `1M`, `6M`, `1Y` or `5Y`. `coverage` says whether the prices reach back far enough for the range: `{"complete": true}`, or for a recent listing `{"complete": false, "firstDate": "2026-10-28", "availableRanges": ["1D", "1W", "1M"]}`. The bars are still returned.

### `GET /stocks/status/`
Provider health, market open/close and `cacheSeconds`.

The old unauthenticated `POST /stocks/cache/clear/` endpoint has been removed; the cache expires by itself.

## Users — profile & settings

### `GET /users/profile/`, `PATCH /users/profile/`
Fetch/update your profile. `GET` also returns `account`: `currency`, `reserved` (money set aside for limit orders), `allocated` (copy-trading allocations) and `contributed` (starting balance plus transfers received, minus transfers sent), which the app uses for account value and all-time return.

### `GET /users/settings/`, `PATCH /users/settings/`
User preferences (currency, market, theme). Changing `display.currency` converts the account's cash to the new currency at the current rate, the same as `POST /users/currency/`.

### `GET /users/currency/`, `POST /users/currency/`
`GET` lists the supported currencies and current exchange rates. `POST {"currency": "INR"}` switches the currency the account's cash is held in and converts buying power, the starting balance, money set aside for limit orders and copy-trading allocations. Returns the new `buyingPower` and `initialBalance`. 400 for a currency with no exchange rate.

### `GET /users/exchange-rates/`
The exchange rates the server converts with, as units of each currency per US dollar, and `source`: `{"source", "label", "asOf", "trusted"}`. When `trusted` is false the rates are the built-in fallback, and trades and currency switches that need a conversion are refused with code `fx_unavailable` until a live source is back.

### `GET /users/stats/`
Aggregate stats (return, win rate, XP, rank). Money figures are in the account's currency. `winRate` is `null` until the account has sold something; `closedTrades` is the number of sells it is based on.

### `GET /users/leaderboard/?sort=portfolio_return&scope=global&limit=50`
`sort` is `portfolio_return`, `realized_profit`, `total_trades`, `win_rate` or `xp`; `scope` is `global` or `friends`. The global board leaves out accounts below `minimums` (`{"trades", "days"}`) and, unless `SHOW_DEMO_ACCOUNTS` is on, seeded demo accounts. For a signed-in caller, `myProgress` says how far they are from qualifying. Entries carry `winRate` (or `null`), `closedTrades`, `isDemo` and `firstTradeAt`.

### `GET /users/achievements/`
Your unlocked achievements.

## Users — trading

### `GET /users/holdings/`
Current portfolio holdings.

### `GET /users/trades/?limit=50&offset=0`
Trade history, newest first. `limit` defaults to 50 and is capped at 1000; page with `offset`. Each trade has `price`, `total` and `currency` in the stock's currency, plus `settledAmount` and `settledCurrency`: what the account paid or received in its own currency (`null` on trades made before conversion existed).

### `POST /users/trades/execute/`
Place a market order. Body: `{"symbol": "AAPL", "type": "BUY", "shares": 10}`. The server fills it at a live quote it fetches; any `price` in the body is ignored. Refused with 400 outside the symbol's market hours.

A stock priced in another currency is converted at the current rate before it is charged to buying power. A refusal returns `{"error", "code"}` and, for `insufficient_buying_power`, also `cost`, `buyingPower` and `currency` in the account's currency. Other codes include `unsupported_currency` (no exchange rate for the stock's currency) and `fx_unavailable` (only the built-in fallback rates are available, so the trade waits for a live rate). Market indices can't be bought.

### `GET /users/watchlist/`, `POST /users/watchlist/`
Watchlist management.

### `GET /users/alerts/`, `POST /users/alerts/`
Price alerts. Create with `{"symbol": "AAPL", "condition": "above", "targetPrice": 200}`. Triggered alerts carry `triggered`, `triggeredAt` and `triggeredPrice`.

### `PATCH /users/alerts/?id=<id>`, `DELETE /users/alerts/?id=<id>`
Turn an alert on or off with `{"enabled": true}` (turning it on re-arms a triggered alert), or delete it.

### `POST /users/reset/`
Reset your virtual portfolio to starting state. Trades, holdings, limit orders and copy-trading relationships are cleared, and returns are measured from the reset onwards.

## Model Signals

### `GET /users/model/`, `PUT /users/model/`, `DELETE /users/model/`
The AI model connected to the account, and the providers this server offers. `PUT` body: `{"provider": "openrouter", "model": "openai/gpt-4o-mini", "apiKey": "...", "baseUrl": "..."}`. Leave `apiKey` out to keep the saved key; `baseUrl` is only for local providers. The key is never returned: the response has `hasKey` and `keyHint` (its last four characters).

### `POST /users/model/test/`
Sends the connected model one short message. `{"ok": true, "reply": "ready"}`, or `502` with the reason.

### `GET /users/signals/?symbol=AAPL&horizon=5`
The latest stored answer for a symbol and horizon (`1`, `5` or `20` trading days). Asks the model nothing. Returns `signal` (or `null`), `connected`, `model`, `trackRecord` (`checked`, `right`, `waiting`) and `horizons`.

### `POST /users/signals/`
Asks the connected model. Body: `{"symbol": "AAPL", "horizon": 5, "refresh": false}`. An answer under 30 minutes old is returned again unless `refresh` is true. `signal` carries `buyChance`, `sellChance`, `confidence`, `reasons`, `baseRate`, `price`, `asOf`, and once checked `resolved`, `priceAfter`, `wentUp`, `calledIt`. Errors carry a `code`: `no_model`, `no_history`, `invalid` (400), `too_many` (429), `model_error`, `model_unavailable`, `unreadable_answer` (502).

## AI Coach

### `GET /users/coaching/dashboard/`
Bundled coaching data — portfolio summary, patterns, scores, tips, LLM availability, model.

### `POST /users/coaching/chat/`
Interactive chat with the AI Coach. Body: `{"message": "...", "history": [...]}`.

## Copy Trading

### `GET /users/copy/leaders/`
Discoverable leader accounts.

### `POST /users/copy/follow/`
Follow a leader. Body: `{"leader_id": ..., "copy_percentage": 100, ...}`.

### `DELETE /users/copy/follow/<id>/`
Unfollow.

## Filings Research

### `GET /filings/health/`
`{status, companies, filings, llm_providers}`.

### `GET /filings/companies/`
List of ingested companies with filing counts.

### `GET /filings/filings/?ticker=<optional>`
List of ingested filings with chunk/section counts.

### `DELETE /filings/filings/<id>/`
Delete a filing (cascades to sections + chunks). If it was the last filing for a company, the company is removed too.

### `GET /filings/search/?q=<query>&hybrid=1&rerank=1&top_k=10&ticker=<optional>`
Retrieval only — returns chunks with score breakdown (dense, sparse, rerank, fused).

### `POST /filings/ask/`
Full QA pipeline. Body:
```json
{
  "question": "...",
  "hybrid": true,
  "rerank": true,
  "agent": false,
  "provider": "openrouter",       // optional per-request override
  "model": "openai/gpt-4o-mini",  // optional
  "tickers": ["AAPL"]              // optional filter
}
```

Response (single-shot):
```json
{
  "question": "...",
  "answer": "...",
  "declined": false,
  "confidence": "medium",
  "citations": [
    {"index": 1, "chunk_id": ..., "company_ticker": "AAPL", "filing_form": "10-K", "filing_date": "2024-11-01", "section_name": "Risk Factors", "snippet": "...", "source_url": "https://sec.gov/...", "score": 0.87},
    ...
  ],
  "usage": {"provider": "openrouter", "model": "anthropic/claude-3.5-sonnet", "input_tokens": 3247, "output_tokens": 412}
}
```

Response (agent mode) — same shape plus a `trace` object with the sub-questions.

Errors:
* `400 {"error": "question is required"}` — empty body.
* `502 {"error": "llm_provider_error", "detail": "...", "hint": "..."}` — LLM upstream failed.

### `POST /filings/ingest/`
Enqueue a URL ingestion. Body: `{"url": "https://www.sec.gov/Archives/..."}`.

Response `202`:
```json
{"id": 3, "url": "...", "status": "pending", "created_at": "..."}
```

Throttled at `10/hour` per client.

### `GET /filings/ingest/status/<job_id>/`
Poll job status. Response:
```json
{
  "id": 3,
  "status": "success",           // pending | running | success | failed
  "progress": "Embedding 412 chunks",
  "chunk_count": 412,
  "section_count": 19,
  "filing": { "id": 4, "company_ticker": "AAPL", ... },
  "started_at": "...",
  "finished_at": "..."
}
```

### `GET /filings/ingest/jobs/?limit=20`
Recent ingest jobs (most recent first).

## Admin

### `/admin/`
Django-Unfold admin dashboard. Log in with a superuser account.

## Public

### `GET /`
API root with an endpoint index.

### `GET /maintenance-status/`
Public maintenance-mode check.

## Auth model

Cookie-based JWT:
* `access_token` — 30 min, sent on every `/api/*` request.
* `refresh_token` — 7 days, path-restricted to `/api/auth/`.
* `auth_active` — non-HTTPOnly flag cookie for the frontend to know "you're logged in" without reading the JWT.

CSRF is handled via SameSite=Lax cookies + explicit CORS allowlist. No CSRF token required for API calls from the configured frontend origin.

## Related

* [Environment Variables](environment-variables.md) — how to configure the server.
* [CLI Commands](cli-commands.md) — non-HTTP ways to interact.
