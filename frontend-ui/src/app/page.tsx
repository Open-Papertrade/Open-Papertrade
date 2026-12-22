"use client";

import { useState, useEffect } from "react";
import {
  Plus,
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  ArrowDownRight,
  PieChart,
  Clock,
  Star,
  RefreshCw,
  Loader2,
  Target,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import QuickSettings from "@/components/QuickSettings";
import { usePortfolio } from "@/context/PortfolioContext";
import { stockAPI, StockQuote } from "@/lib/api";
import { formatCurrency, formatPercent, formatDateTime, signPrefix, signTone } from "@/lib/utils";

export default function Dashboard() {
  const router = useRouter();
  const {
    user,
    accountValue,
    allTimeReturn,
    allTimeReturnPercent,
    totalInvested,
    dayGain,
    dayGainPercent,
    buyingPower,
    holdings,
    watchlist,
    transactions,
    stocks,
    crypto,
    isLoading,
    lastUpdated,
    refreshPrices,
    refreshUserData,
    settings,
    market,
    notifications,
  } = usePortfolio();

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [indices, setIndices] = useState<StockQuote[]>([]);

  // Fetch market indices whenever the market changes
  useEffect(() => {
    stockAPI.getIndices(market).then((res) => {
      setIndices(res.indices);
    }).catch((err) => {
      console.error("Failed to fetch indices:", err);
    });
  }, [market]);

  // Top holdings by value
  const topHoldings = [...holdings]
    .map((h) => ({
      ...h,
      value: h.shares * h.currentPrice,
      gain: (h.currentPrice - h.avgCost) * h.shares,
      gainPercent: h.avgCost > 0 ? ((h.currentPrice - h.avgCost) / h.avgCost) * 100 : 0,
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 4);

  // Best and worst performers
  const performers = [...holdings]
    .map((h) => ({
      ...h,
      gainPercent: h.avgCost > 0 ? ((h.currentPrice - h.avgCost) / h.avgCost) * 100 : 0,
    }))
    .sort((a, b) => b.gainPercent - a.gainPercent);

  const bestPerformer = performers[0];
  const worstPerformer = performers[performers.length - 1];

  // Market movers from stocks
  // A stock that is up never shows as a loser: on a day when almost everything rises,
  // the losers list is short or empty rather than padded with small gainers.
  const gainers = stocks.filter((s) => s.changePercent > 0).sort((a, b) => b.changePercent - a.changePercent).slice(0, 3);
  const losers = stocks.filter((s) => s.changePercent < 0).sort((a, b) => a.changePercent - b.changePercent).slice(0, 3);

  // Starred watchlist items
  const starredWatchlist = watchlist.filter((w) => w.starred).slice(0, 4);

  // Portfolio allocation - detect crypto by checking against loaded crypto symbols
  const cryptoSymbolSet = new Set(crypto.map((c) => c.symbol));
  const stockValue = holdings
    .filter((h) => !cryptoSymbolSet.has(h.symbol))
    .reduce((sum, h) => sum + h.shares * h.currentPrice, 0);
  const cryptoValue = holdings
    .filter((h) => cryptoSymbolSet.has(h.symbol))
    .reduce((sum, h) => sum + h.shares * h.currentPrice, 0);
  const cashValue = buyingPower;
  const totalValue = stockValue + cryptoValue + cashValue;

  const allocation = [
    { label: "Stocks", value: stockValue, percent: totalValue > 0 ? (stockValue / totalValue) * 100 : 0, color: "var(--color-accent)" },
    { label: "Crypto", value: cryptoValue, percent: totalValue > 0 ? (cryptoValue / totalValue) * 100 : 0, color: "var(--color-ink-2)" },
    { label: "Cash", value: cashValue, percent: totalValue > 0 ? (cashValue / totalValue) * 100 : 0, color: "var(--color-rule-2)" },
  ];

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([refreshUserData(), refreshPrices()]);
    setIsRefreshing(false);
  };

  const viewAll = "text-xs font-medium text-ink-2 hover:text-ink hover:underline underline-offset-4 rounded-sm";
  const rowPad = settings.compactMode ? "py-2" : "py-3";

  return (
    <div className="app-shell">
      <Sidebar />

      <main className="app-main">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="page-title">
                Welcome back{user.name ? `, ${user.name.split(" ")[0]}` : ""}
              </h1>
              {lastUpdated && (
                <span className="text-xs text-muted tabular-nums flex items-center gap-1.5">
                  <Clock size={12} aria-hidden="true" />
                  Prices from {lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
              )}
            </div>
            <p className="page-sub">
              Here&apos;s your portfolio overview for today
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <QuickSettings />
            <span className="w-px h-6 bg-rule mx-1" aria-hidden="true" />
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing || isLoading}
              title="Refresh"
              aria-label="Refresh"
              className="btn btn-secondary aspect-square px-0"
            >
              {isRefreshing || isLoading ? (
                <Loader2 size={16} aria-hidden="true" className="animate-spin" />
              ) : (
                <RefreshCw size={16} aria-hidden="true" />
              )}
            </button>
            <Link href="/trade" className="btn btn-primary">
              <Plus size={16} aria-hidden="true" />
              New Trade
            </Link>
          </div>
        </header>

        {/* Market Indices Bar */}
        {indices.length > 0 && (
          <div className="panel flex flex-wrap items-center gap-x-7 gap-y-2 px-5 py-3">
            {indices.map((idx) => (
              <div key={idx.symbol} className="flex items-baseline gap-2.5">
                <span className="text-xs font-medium text-muted">{idx.symbol}</span>
                <span className="text-sm font-semibold tabular-nums text-ink">
                  {idx.price.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </span>
                <span className={`text-xs font-medium tabular-nums ${idx.changePercent >= 0 ? "up" : "down"}`}>
                  {formatPercent(idx.changePercent)}
                </span>
              </div>
            ))}
            {(() => {
              const btc = crypto.find((c) => c.symbol === "BTC");
              return btc ? (
                <div className="flex items-baseline gap-2.5">
                  <span className="text-xs font-medium text-muted">BTC</span>
                  <span className="text-sm font-semibold tabular-nums text-ink">
                    {formatCurrency(btc.price, false, { sourceCurrency: btc.currency || "USD" })}
                  </span>
                  <span className={`text-xs font-medium tabular-nums ${btc.changePercent >= 0 ? "up" : "down"}`}>
                    {formatPercent(btc.changePercent)}
                  </span>
                </div>
              ) : null;
            })()}
          </div>
        )}

        {/* Main Stats Row: one strip, four figures */}
        <div className="stat-strip">
          {/* Account value: cash, money set aside and holdings */}
          <div className="stat">
            <span className="label">Account Value</span>
            <span className="figure-lg">{formatCurrency(accountValue, false)}</span>
            <span className={`flex items-center gap-1 text-xs font-medium tabular-nums ${signTone(dayGain)}`}>
              {dayGain > 0 ? <ArrowUpRight size={13} aria-hidden="true" /> : dayGain < 0 ? <ArrowDownRight size={13} aria-hidden="true" /> : null}
              {signPrefix(dayGain)}{formatCurrency(dayGain, false)} ({formatPercent(dayGainPercent)}) today
            </span>
          </div>

          {/* Total Returns / Total Invested */}
          {settings.showProfitLoss ? (
            <div className="stat">
              <span className="label">All-time Return</span>
              <span className={`figure-lg ${signTone(allTimeReturn)}`}>
                {signPrefix(allTimeReturn)}{formatCurrency(allTimeReturn, false)}
              </span>
              <span className={`flex items-center gap-1 text-xs font-medium tabular-nums ${signTone(allTimeReturn)}`}>
                {allTimeReturn > 0 ? <TrendingUp size={13} aria-hidden="true" /> : allTimeReturn < 0 ? <TrendingDown size={13} aria-hidden="true" /> : null}
                {formatPercent(allTimeReturnPercent)} on money put in
              </span>
            </div>
          ) : (
            <div className="stat">
              <span className="label">Total Invested</span>
              <span className="figure-lg">{formatCurrency(totalInvested, false)}</span>
              <span className="text-xs text-muted">Across {holdings.length} positions</span>
            </div>
          )}

          {/* Buying Power */}
          <div className="stat">
            <span className="label">Buying Power</span>
            <span className="figure-lg">{formatCurrency(buyingPower, false, { convertFromUSD: false })}</span>
            <span className="text-xs text-muted">Available to trade</span>
          </div>

          {/* Active Positions */}
          <div className="stat">
            <span className="label">Active Positions</span>
            <span className="figure-lg">{holdings.length}</span>
            <span className="text-xs text-muted tabular-nums">
              {holdings.filter((h) => !cryptoSymbolSet.has(h.symbol)).length} stocks, {holdings.filter((h) => cryptoSymbolSet.has(h.symbol)).length} crypto
            </span>
          </div>
        </div>

        {/* Content Row */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          {/* Left Column - Holdings & Performance */}
          <div className="xl:col-span-2 flex flex-col gap-5 min-w-0">
            {/* Top Holdings */}
            <section className="panel flex flex-col overflow-hidden" aria-labelledby="dash-holdings">
              <div className="panel-head">
                <h2 id="dash-holdings" className="panel-title">Top Holdings</h2>
                <Link href="/portfolio" className={viewAll}>View all</Link>
              </div>

              {holdings.length === 0 ? (
                <div className="empty">
                  <PieChart size={28} aria-hidden="true" className="text-muted mb-1" />
                  <span className="empty-title">No holdings yet</span>
                  <span className="text-xs text-muted">Start trading to build your portfolio</span>
                  <Link href="/trade" className="btn btn-secondary btn-sm mt-3">
                    Make Your First Trade
                  </Link>
                </div>
              ) : (
                <div>
                  {topHoldings.map((holding) => (
                    <div
                      key={holding.symbol}
                      onClick={() => router.push(`/trade?symbol=${holding.symbol}`)}
                      className={`list-row is-clickable justify-between px-5 ${rowPad} cursor-pointer`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 shrink-0 rounded-md bg-paper-3 grid place-items-center text-xs font-semibold text-ink-2" aria-hidden="true">
                          {holding.symbol.slice(0, 2)}
                        </span>
                        <div className="min-w-0">
                          <div className="ticker text-sm">{holding.symbol}</div>
                          <div className="text-xs text-muted tabular-nums">{holding.shares} shares</div>
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-sm font-semibold text-ink">
                          {formatCurrency(holding.value, false, { sourceCurrency: holding.currency || "USD" })}
                        </div>
                        {settings.showProfitLoss ? (
                          <div className={`text-xs font-medium flex items-center justify-end gap-1 ${holding.gainPercent >= 0 ? "up" : "down"}`}>
                            {holding.gainPercent >= 0 ? <ArrowUpRight size={12} aria-hidden="true" /> : <ArrowDownRight size={12} aria-hidden="true" />}
                            {formatPercent(holding.gainPercent)}
                          </div>
                        ) : (
                          <div className="text-xs text-muted">
                            {formatCurrency(holding.currentPrice, false, { sourceCurrency: holding.currency || "USD" })}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Best/Worst Performers */}
            {holdings.length > 0 && settings.showProfitLoss && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {/* Best Performer */}
                <div className="panel p-5 flex flex-col gap-3">
                  <span className="label">Best Performer</span>
                  {bestPerformer && (
                    <div className="flex items-end justify-between gap-3">
                      <div className="min-w-0">
                        <div className="ticker text-lg">{bestPerformer.symbol}</div>
                        <div className="text-xs text-muted truncate">{bestPerformer.name}</div>
                      </div>
                      <div className="text-lg font-semibold tabular-nums up">
                        {formatPercent(bestPerformer.gainPercent)}
                      </div>
                    </div>
                  )}
                </div>

                {/* Worst Performer */}
                <div className="panel p-5 flex flex-col gap-3">
                  <span className="label">Needs Attention</span>
                  {worstPerformer && worstPerformer.gainPercent < 0 ? (
                    <div className="flex items-end justify-between gap-3">
                      <div className="min-w-0">
                        <div className="ticker text-lg">{worstPerformer.symbol}</div>
                        <div className="text-xs text-muted truncate">{worstPerformer.name}</div>
                      </div>
                      <div className="text-lg font-semibold tabular-nums down">
                        {formatPercent(worstPerformer.gainPercent)}
                      </div>
                    </div>
                  ) : (
                    <div className="text-sm text-muted">All positions are profitable!</div>
                  )}
                </div>
              </div>
            )}

            {/* Weekly Summary */}
            {notifications.weeklyReport && (
              <section className="panel" aria-labelledby="dash-weekly">
                <div className="panel-head">
                  <h2 id="dash-weekly" className="panel-title">Weekly Summary</h2>
                </div>
                <div className="grid grid-cols-2 gap-x-6 gap-y-4 p-5">
                  <div className="flex flex-col gap-1">
                    <span className="label">Trades This Week</span>
                    <span className="text-lg font-semibold tabular-nums text-ink">
                      {transactions.filter((tx) => {
                        const txDate = new Date(tx.date);
                        const now = new Date();
                        const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
                        return txDate >= weekAgo;
                      }).length}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="label">All-time Return</span>
                    <span className={`text-lg font-semibold tabular-nums ${signTone(allTimeReturn)}`}>
                      {signPrefix(allTimeReturn)}{formatCurrency(allTimeReturn, false)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="label">Active Positions</span>
                    <span className="text-lg font-semibold tabular-nums text-ink">{holdings.length}</span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="label">Buying Power</span>
                    <span className="text-lg font-semibold tabular-nums text-ink">
                      {formatCurrency(buyingPower, false, { convertFromUSD: false })}
                    </span>
                  </div>
                </div>
              </section>
            )}

            {/* Market Movers */}
            {notifications.marketNews && (
              <section className="panel flex flex-col overflow-hidden" aria-labelledby="dash-movers">
                <div className="panel-head">
                  <h2 id="dash-movers" className="panel-title">Market Movers</h2>
                  <Link href="/markets" className={viewAll}>View markets</Link>
                </div>

                <div className="grid grid-cols-2 divide-x divide-rule">
                  {[
                    { title: "Top Gainers", list: gainers, none: "Nothing in this list is up today" },
                    { title: "Top Losers", list: losers, none: "Nothing in this list is down today" },
                  ].map((col) => (
                    <div key={col.title} className="p-3">
                      <div className="label px-2 mb-2">{col.title}</div>
                      <div className="flex flex-col">
                        {col.list.length > 0 ? col.list.map((stock) => (
                          <Link
                            key={stock.symbol}
                            href={`/trade?symbol=${stock.symbol}`}
                            className="flex items-center justify-between min-h-10 px-2 rounded-md hover:bg-paper-3 transition-colors"
                          >
                            <span className="ticker text-sm">{stock.symbol}</span>
                            <span className={`text-sm font-medium tabular-nums ${signTone(stock.changePercent)}`}>
                              {formatPercent(stock.changePercent)}
                            </span>
                          </Link>
                        )) : stocks.length > 0 ? (
                          <p className="px-2 py-1 text-sm text-muted">{col.none}</p>
                        ) : (
                          <div className="flex flex-col gap-2 px-2 py-1" role="status">
                            <span className="visually-hidden">Loading…</span>
                            <span className="skeleton h-4 w-3/4" />
                            <span className="skeleton h-4 w-2/3" />
                            <span className="skeleton h-4 w-1/2" />
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Right Column - Allocation, Watchlist, Recent */}
          <div className="flex flex-col gap-5 min-w-0">
            {/* Portfolio Allocation */}
            <section className="panel" aria-labelledby="dash-allocation">
              <div className="panel-head">
                <h2 id="dash-allocation" className="panel-title">Allocation</h2>
              </div>
              <div className="p-5 flex flex-col gap-4">
                {/* Allocation Bar */}
                <div
                  className="h-2 rounded-full overflow-hidden flex gap-px bg-paper-3"
                  role="img"
                  aria-label={allocation.map((a) => `${a.label} ${a.percent.toFixed(1)}%`).join(", ")}
                >
                  {allocation.map((item) => (
                    item.percent > 0 && (
                      <div
                        key={item.label}
                        className="h-full"
                        style={{ width: `${item.percent}%`, backgroundColor: item.color }}
                      />
                    )
                  ))}
                </div>

                {/* Legend */}
                <div className="flex flex-col gap-2.5">
                  {allocation.map((item) => (
                    <div key={item.label} className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-xs" style={{ backgroundColor: item.color }} aria-hidden="true" />
                        <span className="text-sm text-ink-2">{item.label}</span>
                      </div>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="text-sm text-ink">{formatCurrency(item.value, false)}</span>
                        <span className="text-xs text-muted w-12 text-right">{item.percent.toFixed(1)}%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Watchlist Highlights */}
            <section className="panel flex flex-col overflow-hidden" aria-labelledby="dash-watchlist">
              <div className="panel-head">
                <h2 id="dash-watchlist" className="panel-title">Watchlist</h2>
                <Link href="/watchlist" className={viewAll}>View all</Link>
              </div>

              {watchlist.length === 0 ? (
                <div className="empty py-8">
                  <Star size={22} aria-hidden="true" className="text-muted" />
                  <span className="text-sm text-muted">No stocks in watchlist</span>
                  <Link href="/watchlist" className="text-sm font-medium text-accent hover:underline underline-offset-4 rounded-sm">
                    Add stocks to watch
                  </Link>
                </div>
              ) : (
                <div>
                  {(starredWatchlist.length > 0 ? starredWatchlist : watchlist.slice(0, 4)).map((item) => (
                    <div
                      key={item.symbol}
                      onClick={() => router.push(`/trade?symbol=${item.symbol}`)}
                      className="list-row is-clickable justify-between px-5 cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        {item.starred && <Star size={11} aria-label="Starred" className="text-accent fill-current" />}
                        <span className="ticker text-sm">{item.symbol}</span>
                      </div>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="text-sm text-ink-2">
                          {formatCurrency(item.price, false, { sourceCurrency: item.currency || "USD" })}
                        </span>
                        <span className={`text-sm font-medium w-16 text-right ${item.changePercent >= 0 ? "up" : "down"}`}>
                          {formatPercent(item.changePercent)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Recent Transactions */}
            <section className="panel flex flex-col overflow-hidden flex-1" aria-labelledby="dash-activity">
              <div className="panel-head">
                <h2 id="dash-activity" className="panel-title">Recent Activity</h2>
                <Link href="/history" className={viewAll}>View all</Link>
              </div>

              {transactions.length === 0 ? (
                <div className="empty py-8 flex-1">
                  <Target size={22} aria-hidden="true" className="text-muted" />
                  <span className="text-sm text-muted">No transactions yet</span>
                  <Link href="/trade" className="text-sm font-medium text-accent hover:underline underline-offset-4 rounded-sm">
                    Start trading
                  </Link>
                </div>
              ) : (
                <div className="overflow-auto">
                  {transactions.slice(0, 5).map((tx) => (
                    <div key={tx.id} className={`list-row justify-between px-5 ${rowPad}`}>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="tag">{tx.type.charAt(0) + tx.type.slice(1).toLowerCase()}</span>
                        <div className="min-w-0">
                          <div className="ticker text-sm">{tx.symbol}</div>
                          <div className="text-xs text-muted tabular-nums whitespace-nowrap">
                            {tx.shares} shares @ {formatCurrency(tx.price, false, { sourceCurrency: tx.currency })}
                          </div>
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-sm font-medium text-ink">
                          {tx.type === "BUY" ? "-" : "+"}{formatCurrency(tx.total, false, { sourceCurrency: tx.currency })}
                        </div>
                        <div className="text-xs text-muted whitespace-nowrap">{formatDateTime(tx.date)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Quick Actions */}
        <nav aria-label="Quick actions" className="grid grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            { href: "/trade", icon: <Plus size={18} aria-hidden="true" />, title: "New Trade", sub: "Buy or sell stocks" },
            { href: "/markets", icon: <TrendingUp size={18} aria-hidden="true" />, title: "Markets", sub: "Explore stocks & crypto" },
            { href: "/portfolio", icon: <PieChart size={18} aria-hidden="true" />, title: "Portfolio", sub: "View your holdings" },
            { href: "/history", icon: <Clock size={18} aria-hidden="true" />, title: "History", sub: "Past transactions" },
          ].map((a) => (
            <Link
              key={a.href}
              href={a.href}
              className="panel flex items-center gap-3 p-4 text-ink-2 hover:bg-paper-3 hover:border-rule-2 transition-colors"
            >
              {a.icon}
              <span className="min-w-0">
                <span className="block text-sm font-medium text-ink">{a.title}</span>
                <span className="block text-xs text-muted">{a.sub}</span>
              </span>
            </Link>
          ))}
        </nav>
      </main>
    </div>
  );
}
