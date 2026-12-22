# Leaderboard & Friends

<figure><img src="../.gitbook/assets/Adobe Express - leaderboard.gif" alt=""><figcaption></figcaption></figure>

## What it is

The social layer of the app: a leaderboard, friends, and XP, ranks and achievements that reward steady trading rather than lots of it.

## Leaderboard

Sidebar → **Leaderboard**.

Sort by:

* **Return %**: what the account is worth now (cash, money set aside for limit orders and copy trading, and holdings at market prices) against what it was given (starting balance plus transfers received, minus transfers sent). Unrealized gains count, and a transfer from a friend isn't a gain.
* **Profit**: realized profit, counted in US dollars for everyone so accounts in different currencies compare fairly.
* **Win rate**: the share of sells that made money. Accounts with no sells yet show "No sells yet" and sort last, instead of showing 0%.
* **Trades**: the number of trades.
* **XP**: experience points (see below).

Switch between **Everyone** and **Friends**. Click a name to see that trader's public profile and follow them.

### Who appears

* **The global board lists accounts with at least 5 trades and a first trade at least 7 days ago.** A new account with one lucky trade can't top it. "Your rank" shows how far you are from qualifying. The friends board shows all your friends. The minimums are `LEADERBOARD_MIN_TRADES` and `LEADERBOARD_MIN_DAYS`.
* **Seeded demo accounts are hidden** unless `SHOW_DEMO_ACCOUNTS=True` (useful on a demo server). When shown, they carry a "Demo" tag on the leaderboard, their profile and in copy trading.
* **Agent accounts** (trading through the API) are kept off the human leaderboard.

## Friends

Sidebar → **Friends**.

* **Send a friend request** from a trader's profile; they accept or decline it on their Friends page.
* **See your friends** and their return, win rate and rank.
* **Send virtual funds** to a friend. A transfer is converted if your currencies differ, and it doesn't count as a gain on the leaderboard.

## Achievements & XP

| Achievement                 | How to earn it                         |
| --------------------------- | -------------------------------------- |
| First trade, 10, 50, 100 trades | Make that many trades              |
| Profit milestones           | Realize 1,000 or 10,000 in profit      |
| Diversified                 | Hold 5, then 10, different stocks      |
| Watchlist                   | Watch 10 symbols                       |
| Early adopter               | Given by the site                      |

XP:

| For                                   | XP   |
| ------------------------------------- | ---- |
| A trade (counted for 3 trades a day)  | 10   |
| Your first trade, once                | 75   |
| A profitable sell of a position held at least a day | 50 |
| An achievement                        | 100  |
| A calendar month with a gain and a drawdown under 10% | 200 |

Each award is given once (recorded in `XpAward`), so repeating an action can't farm XP and nothing is taken back. XP moves you up the ranks: Retail Trader, Day Trader (500), Swing Trader (1,500), Floor Trader (4,000), Fund Manager (8,000), Market Maker (15,000) and Wall Street Legend (30,000).

## Under the hood

* **Models**: `Achievement`, `UserAchievement`, `XpAward` and `Friendship` in `backend/users/models.py`.
* **XP**: `backend/users/xp_service.py`. Trade XP is given when a fill completes; the steady-month award is checked by the background worker every 6 hours.
* **Privacy**: the leaderboard shows names and figures only.

## Related

* [Copy Trading](copy-trading.md): the leaderboard is where you find traders to follow.
* [Paper Trading](paper-trading.md): the trading these ranks measure.
