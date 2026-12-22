"use client";

import { useMemo } from "react";
import type { ReactElement } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  ArrowDownRight,
  PieChart,
  Wallet,
  Plus,
  ExternalLink,
  RefreshCw,
  Loader2,
  AlertCircle,
  Clock,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import PageHeader from "@/components/PageHeader";
import { usePortfolio } from "@/context/PortfolioContext";
import { formatCurrency, formatPercent, signPrefix, signTone } from "@/lib/utils";
import { todaysChange } from "@/lib/dayChange";

export default function PortfolioPage() {
  const router = useRouter();
  const {
    holdings,
    holdingsValue,
    totalInvested,
    unrealizedGain,
    unrealizedGainPercent,
    dayGain,
    dayGainPercent,
    buyingPower,
    getStockBySymbol,
    transactions,
    isLoading,
    error,
    lastUpdated,
    refreshPrices,
    refreshUserData,
    settings,
  } = usePortfolio();

  // Handle manual refresh
  const handleRefresh = async () => {
    await Promise.all([refreshUserData(), refreshPrices()]);
  };

  // Calculate P/L for each holding and sort
  const holdingsWithPL = useMemo(() => {
    return holdings.map((holding) => {
      const stock = getStockBySymbol(holding.symbol);
      const currentPrice = stock?.price || holding.currentPrice;
      const value = holding.shares * currentPrice;
      const costBasis = holding.shares * holding.avgCost;
      const pl = value - costBasis;
      const plPercent = costBasis > 0 ? (pl / costBasis) * 100 : 0;
      // Use change data from holding (set during refresh) or fallback to stock
      const change = holding.change ?? stock?.change ?? 0;
      const changePercent = holding.changePercent ?? stock?.changePercent ?? 0;
      // Today's gain on this position, with shares bought today counted from their buy price.
      const dayChange = todaysChange(
        { symbol: holding.symbol, shares: holding.shares, price: currentPrice, change },
        transactions, new Date(),
      ).amount;

      return {
        ...holding,
        currentPrice,
        value,
        costBasis,
        pl,
        plPercent,
        dayChange,
        dayChangePercent: changePercent,
        currency: holding.currency || stock?.currency || "USD",
      };
    });
  }, [holdings, getStockBySymbol, transactions]);

  // Sort by value for allocation
  const sortedByValue = useMemo(
    () => [...holdingsWithPL].sort((a, b) => b.value - a.value),
    [holdingsWithPL]
  );

  // Top gainers and losers
  const topGainer = useMemo(
    () => {
      const candidates = holdingsWithPL.filter(h => h.plPercent > 0);
      return candidates.length > 0
        ? candidates.reduce((best, h) => (h.plPercent > best.plPercent ? h : best))
        : null;
    },
    [holdingsWithPL]
  );

  const topLoser = useMemo(
    () => {
      const candidates = holdingsWithPL.filter(h => h.plPercent < 0);
      return candidates.length > 0
        ? candidates.reduce((worst, h) => (h.plPercent < worst.plPercent ? h : worst))
        : null;
    },
    [holdingsWithPL]
  );

  // Allocation colors: the chart series ramp from tokens.css, in fixed order (six slices at most)
  const COLORS = [
    "var(--color-series-1)",
    "var(--color-series-2)",
    "var(--color-series-3)",
    "var(--color-series-4)",
    "var(--color-series-5)",
    "var(--color-series-6)",
  ];

  // Calculate allocation percentages
  const allocations = useMemo(() => {
    if (holdingsValue === 0) return [];
    return sortedByValue.slice(0, 6).map((h, i) => ({
      symbol: h.symbol,
      name: h.name,
      value: h.value,
      percent: (h.value / holdingsValue) * 100,
      color: COLORS[i % COLORS.length],
    }));
  }, [sortedByValue, holdingsValue]);

  // "Others" category if more than 6 holdings
  const othersValue = useMemo(() => {
    if (sortedByValue.length <= 6) return 0;
    return sortedByValue.slice(6).reduce((sum, h) => sum + h.value, 0);
  }, [sortedByValue]);

  const handleRowClick = (symbol: string) => {
    router.push(`/trade?symbol=${symbol}`);
  };

  // Empty state
  if (holdings.length === 0) {
    return (
      <div className="app-shell">
        <Sidebar />
        <main className="app-main">
          {/* The header grows to fill the row so its actions sit beside Refresh; on a phone Refresh wraps below */}
          <div className="flex flex-wrap items-start justify-between gap-4 [&>header]:flex-[1_1_32rem] [&>header]:min-w-0">
            <PageHeader
              title="Portfolio"
              subtitle="Track your holdings and investment performance"
            />

            {/* Refresh Button */}
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isLoading}
              className="btn btn-secondary btn-sm"
            >
              {isLoading ? (
                <Loader2 size={14} aria-hidden="true" className="animate-spin" />
              ) : (
                <RefreshCw size={14} aria-hidden="true" />
              )}
              {isLoading ? "Refreshing..." : "Refresh"}
            </button>
          </div>

          {/* Error Banner */}
          {error && (
            <div className="notice notice-error">
              <AlertCircle size={16} aria-hidden="true" className="text-error shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex-1 flex items-center justify-center">
            <div className="empty max-w-md">
              {isLoading ? (
                <Loader2 size={28} aria-hidden="true" className="text-accent animate-spin mb-1" />
              ) : (
                <PieChart size={28} aria-hidden="true" className="text-muted mb-1" />
              )}
              <h2 className="text-lg font-semibold text-ink">
                {isLoading ? "Loading your portfolio..." : "No holdings yet"}
              </h2>
              <p className="text-sm text-muted">
                {isLoading
                  ? "Fetching your holdings and current prices from the market."
                  : "Start building your portfolio by buying your first stock or crypto. Your holdings will appear here."}
              </p>
              {!isLoading && (
                <>
                  <Link href="/trade" className="btn btn-secondary mt-4">
                    <Plus size={16} aria-hidden="true" />
                    Make your first trade
                  </Link>
                  <div className="flex items-center gap-2 text-sm text-muted mt-2">
                    <Wallet size={14} aria-hidden="true" />
                    <span>
                      Buying Power: <span className="text-ink tabular-nums">{formatCurrency(buyingPower, false, { convertFromUSD: false })}</span>
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  const summaryCard = "stat";
  const quietLink = "text-xs font-medium text-ink-2 hover:text-ink hover:underline underline-offset-4 rounded-sm";
  // Table cells: the head stays put while the body scrolls; the outer cells line up with the panel head
  const th = "bg-paper-2 border-b-0 shadow-[inset_0_-1px_0_var(--color-rule)] first:pl-4 last:pr-4 max-sm:first:sticky max-sm:first:left-0 max-sm:first:z-[1] max-sm:first:shadow-[inset_0_-1px_0_var(--color-rule),inset_-1px_0_0_var(--color-rule)]";
  // On phones the asset column stays pinned while the figures scroll beside it.
  const td = `${settings.compactMode ? "py-2" : "py-3.5"} first:pl-4 last:pr-4 max-sm:first:sticky max-sm:first:left-0 max-sm:first:z-[1] max-sm:first:bg-paper-2 max-sm:first:shadow-[inset_-1px_0_0_var(--color-rule)] max-sm:first:group-hover:bg-paper-3`;

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        <PageHeader
          title="Portfolio"
          subtitle="Track your holdings and investment performance"
        />

        {/* Error Banner */}
        {error && (
          <div className="notice notice-error">
            <AlertCircle size={16} aria-hidden="true" className="text-error shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Summary Row: one stat strip */}
        <div className="stat-strip">
          {/* Holdings at market prices (the dashboard shows the whole account) */}
          <div className={summaryCard}>
            <span className="label">Holdings Value
            </span>
            <span className="figure-lg">
              {formatCurrency(holdingsValue, false, { convertFromUSD: false })}
            </span>
            <span
              className={`flex items-center gap-1 text-xs font-medium tabular-nums ${signTone(dayGain)}`}
            >
              {dayGain > 0 ? (
                <ArrowUpRight size={14} aria-hidden="true" />
              ) : dayGain < 0 ? (
                <ArrowDownRight size={14} aria-hidden="true" />
              ) : null}
              <span>
                {signPrefix(dayGain)}
                {formatCurrency(dayGain, false, { convertFromUSD: false })} today
              </span>
            </span>
          </div>

          {/* Total Returns (shown) / Total Invested (when P/L hidden) */}
          {settings.showProfitLoss ? (
            <div className={summaryCard}>
              <span className="label">Unrealized Gain
              </span>
              <span className={`figure-lg ${signTone(unrealizedGain)}`}>
                {signPrefix(unrealizedGain)}
                {formatCurrency(unrealizedGain, false, { convertFromUSD: false })}
              </span>
              <span className="text-xs text-muted tabular-nums">
                {formatPercent(unrealizedGainPercent)} on what you hold now
              </span>
            </div>
          ) : (
            <div className={summaryCard}>
              <span className="label">Total Invested
              </span>
              <span className="figure-lg">
                {formatCurrency(totalInvested, false, { convertFromUSD: false })}
              </span>
              <span className="text-xs text-muted tabular-nums">
                in {holdings.length} position{holdings.length !== 1 ? "s" : ""}
              </span>
            </div>
          )}

          {/* Invested Amount */}
          <div className={summaryCard}>
            <span className="label">Invested
            </span>
            <span className="figure-lg">
              {formatCurrency(totalInvested, false, { convertFromUSD: false })}
            </span>
            <span className="text-xs text-muted tabular-nums">
              in {holdings.length} position{holdings.length !== 1 ? "s" : ""}
            </span>
          </div>

          {/* Buying Power */}
          <div className={summaryCard}>
            <span className="label">Buying Power
            </span>
            <span className="figure-lg">
              {formatCurrency(buyingPower, false, { convertFromUSD: false })}
            </span>
            <Link
              href="/trade"
              className="self-start text-xs font-medium text-accent hover:underline underline-offset-4 rounded-sm"
            >
              Trade now
            </Link>
          </div>
        </div>

        {/* Main Content Row: side by side from xl, stacked below */}
        <div className="flex flex-col xl:flex-row gap-5 xl:flex-1 xl:min-h-0">
          {/* Holdings Table */}
          <section
            className="panel min-w-0 flex flex-col overflow-hidden xl:flex-1 xl:self-start"
            aria-labelledby="portfolio-holdings"
          >
            <div className="panel-head">
              <h2 id="portfolio-holdings" className="panel-title tabular-nums">
                Holdings ({holdings.length})
              </h2>
              <Link href="/trade" className={`${quietLink} flex items-center gap-1`}>
                <Plus size={12} aria-hidden="true" />
                Add position
              </Link>
            </div>

            {/* Table: scrolls inside the panel, both ways */}
            <div className="flex-1 min-h-0 overflow-auto">
              <table className="table min-w-[36rem] max-sm:min-w-0">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th scope="col" className={th}>Asset</th>
                    <th scope="col" className={`${th} num max-sm:hidden`}>Shares</th>
                    <th scope="col" className={`${th} num max-sm:hidden`}>Price</th>
                    <th scope="col" className={`${th} num`}>Value</th>
                    {settings.showProfitLoss && (
                      <th scope="col" className={`${th} num`}>P/L</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {holdingsWithPL.map((holding) => {

                    return (
                      <tr
                        key={holding.symbol}
                        onClick={() => handleRowClick(holding.symbol)}
                        className="cursor-pointer hover:bg-paper-3 transition-colors group"
                      >
                        {/* Asset */}
                        <td className={td}>
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className="w-9 h-9 shrink-0 rounded-md bg-paper-3 grid place-items-center text-xs font-semibold text-ink-2 max-sm:hidden"
                              aria-hidden="true"
                            >
                              {holding.symbol.slice(0, 2)}
                            </span>
                            <div className="min-w-0">
                              <div className="ticker text-sm flex items-center gap-1">
                                {holding.symbol}
                                <ExternalLink
                                  size={10}
                                  aria-hidden="true"
                                  className="text-muted opacity-0 group-hover:opacity-100 transition-opacity"
                                />
                              </div>
                              <div className="text-xs text-muted truncate max-w-[16rem] max-sm:max-w-[8.5rem]">
                                {holding.name}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Shares */}
                        <td className={`${td} num text-ink-2 max-sm:hidden`}>{holding.shares}</td>

                        {/* Price */}
                        <td className={`${td} num max-sm:hidden`}>
                          <div>
                            {formatCurrency(holding.currentPrice, false, {
                              sourceCurrency: holding.currency,
                            })}
                          </div>
                          <div className={`text-xs ${signTone(holding.dayChangePercent)}`}>
                            {formatPercent(holding.dayChangePercent)}
                          </div>
                        </td>

                        {/* Value */}
                        <td className={`${td} num font-medium`}>
                          {formatCurrency(holding.value, false, {
                            sourceCurrency: holding.currency,
                          })}
                        </td>

                        {/* P/L */}
                        {settings.showProfitLoss && (
                          <td className={`${td} num`}>
                            <div className={`font-medium ${signTone(holding.pl)}`}>
                              {signPrefix(holding.pl)}
                              {formatCurrency(holding.pl, false, {
                                sourceCurrency: holding.currency,
                              })}
                            </div>
                            <div className={`text-xs ${signTone(holding.pl)}`}>
                              {formatPercent(holding.plPercent)}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Right Sidebar */}
          <div className="w-full xl:w-[340px] flex flex-col gap-5 shrink-0">
            {/* Allocation Card */}
            <section className="panel" aria-labelledby="portfolio-allocation">
              <div className="panel-head">
                <h2 id="portfolio-allocation" className="panel-title">Allocation</h2>
                <PieChart size={14} aria-hidden="true" className="text-muted" />
              </div>

              <div className="p-5">
                {/* Donut Chart Visual: the legend below carries the same figures */}
                <div
                  className="relative w-32 h-32 mx-auto mb-5"
                  role="img"
                  aria-label={`Allocation chart of ${holdings.length} positions; the list below gives each share`}
                >
                  <svg viewBox="0 0 100 100" aria-hidden="true" className="w-full h-full -rotate-90">
                    {allocations.reduce(
                      (acc, alloc, i) => {
                        const circumference = 2 * Math.PI * 40;
                        const strokeDasharray = (alloc.percent / 100) * circumference;
                        const strokeDashoffset = -acc.offset;

                        acc.elements.push(
                          <circle
                            key={alloc.symbol}
                            cx="50"
                            cy="50"
                            r="40"
                            fill="none"
                            style={{ stroke: alloc.color }}
                            strokeWidth="12"
                            strokeDasharray={`${strokeDasharray} ${circumference}`}
                            strokeDashoffset={strokeDashoffset}
                          />
                        );
                        acc.offset += strokeDasharray;
                        return acc;
                      },
                      { elements: [] as ReactElement[], offset: 0 }
                    ).elements}
                    {othersValue > 0 && (
                      <circle
                        cx="50"
                        cy="50"
                        r="40"
                        fill="none"
                        style={{ stroke: "var(--color-rule-2)" }}
                        strokeWidth="12"
                        strokeDasharray={`${((othersValue / holdingsValue) * 100 / 100) * (2 * Math.PI * 40)} ${2 * Math.PI * 40}`}
                        strokeDashoffset={-allocations.reduce((sum, a) => sum + (a.percent / 100) * (2 * Math.PI * 40), 0)}
                      />
                    )}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-lg font-semibold tabular-nums text-ink">
                      {holdings.length}
                    </span>
                    <span className="text-xs text-muted">positions</span>
                  </div>
                </div>

                {/* Allocation List */}
                <div className="flex flex-col gap-2.5">
                  {allocations.map((alloc) => (
                    <div key={alloc.symbol} className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: alloc.color }}
                          aria-hidden="true"
                        />
                        <span className="text-xs text-ink truncate">{alloc.symbol}</span>
                      </div>
                      <span className="text-xs text-muted tabular-nums">
                        {alloc.percent.toFixed(1)}%
                      </span>
                    </div>
                  ))}
                  {othersValue > 0 && (
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: "var(--color-rule-2)" }}
                          aria-hidden="true"
                        />
                        <span className="text-xs text-muted tabular-nums">
                          Others ({sortedByValue.length - 6})
                        </span>
                      </div>
                      <span className="text-xs text-muted tabular-nums">
                        {((othersValue / holdingsValue) * 100).toFixed(1)}%
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Top Performers */}
            {settings.showProfitLoss && (
            <section className="panel shrink-0 overflow-hidden" aria-labelledby="portfolio-performance">
              <div className="panel-head">
                <h2 id="portfolio-performance" className="panel-title">Performance</h2>
              </div>

              {/* Top Gainer */}
              {topGainer && (
                <div
                  className="list-row is-clickable justify-between cursor-pointer"
                  onClick={() => handleRowClick(topGainer.symbol)}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <TrendingUp size={14} aria-hidden="true" className="text-muted shrink-0" />
                    <div className="min-w-0">
                      <span className="label block">Top Gainer</span>
                      <div className="ticker text-sm">{topGainer.symbol}</div>
                    </div>
                  </div>
                  <span className="text-sm font-semibold tabular-nums up">
                    {topGainer.plPercent >= 0 ? "+" : ""}{topGainer.plPercent.toFixed(2)}%
                  </span>
                </div>
              )}

              {/* Top Loser */}
              {topLoser && topLoser.pl < 0 && (
                <div
                  className="list-row is-clickable justify-between cursor-pointer"
                  onClick={() => handleRowClick(topLoser.symbol)}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <TrendingDown size={14} aria-hidden="true" className="text-muted shrink-0" />
                    <div className="min-w-0">
                      <span className="label block">Top Loser</span>
                      <div className="ticker text-sm">{topLoser.symbol}</div>
                    </div>
                  </div>
                  <span className="text-sm font-semibold tabular-nums down">
                    {topLoser.plPercent.toFixed(2)}%
                  </span>
                </div>
              )}
            </section>
            )}

            {/* Quick Stats */}
            <section className="panel flex-1" aria-labelledby="portfolio-today">
              <div className="panel-head">
                <h2 id="portfolio-today" className="panel-title">Today’s Summary</h2>
              </div>

              <div className="p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="label">Day’s Change</span>
                  <span
                    className={`text-sm font-medium tabular-nums ${
                      dayGain >= 0 ? "up" : "down"
                    }`}
                  >
                    {dayGain >= 0 ? "+" : ""}
                    {formatCurrency(dayGain, false, { convertFromUSD: false })}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="label">Day’s Return</span>
                  <span
                    className={`text-sm font-medium tabular-nums ${
                      dayGainPercent >= 0 ? "up" : "down"
                    }`}
                  >
                    {formatPercent(dayGainPercent)}
                  </span>
                </div>
                <div className="h-px bg-rule" aria-hidden="true" />
                <div className="flex items-center justify-between gap-3">
                  <span className="label">Winners</span>
                  <span className="text-sm tabular-nums text-ink">
                    {holdingsWithPL.filter((h) => h.dayChange > 0).length}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="label">Losers</span>
                  <span className="text-sm tabular-nums text-ink">
                    {holdingsWithPL.filter((h) => h.dayChange < 0).length}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="label">Unchanged</span>
                  <span className="text-sm tabular-nums text-ink">
                    {holdingsWithPL.filter((h) => h.dayChange === 0).length}
                  </span>
                </div>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
