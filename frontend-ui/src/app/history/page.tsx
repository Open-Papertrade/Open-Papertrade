"use client";

import { useState } from "react";
import Sidebar from "@/components/Sidebar";
import PageHeader from "@/components/PageHeader";
import MetricCard from "@/components/MetricCard";
import { usePortfolio } from "@/context/PortfolioContext";
import { convertCurrency, formatCurrency, formatDate } from "@/lib/utils";

export default function HistoryPage() {
  const { transactions, currency } = usePortfolio();
  const [filter, setFilter] = useState<"ALL" | "BUY" | "SELL">("ALL");

  // Each trade's price and total are in the stock's own currency (rupees for Indian
  // stocks, dollars for US ones). Convert to the display currency before adding up.
  const inDisplayCurrency = (amount: number, from: string) => convertCurrency(amount, from, currency);
  // What a trade moved in the account: the amount recorded when it filled, when there is one
  // in today's account currency; otherwise its total converted at today's rate.
  const accountAmount = (tx: (typeof transactions)[number]) =>
    tx.settledAmount != null && tx.settledCurrency
      ? inDisplayCurrency(tx.settledAmount, tx.settledCurrency)
      : inDisplayCurrency(tx.total, tx.currency);

  const exportCSV = () => {
    if (transactions.length === 0) return;
    const header = "Date,Type,Symbol,Shares,Price,Total,Currency,Account amount,Account currency";
    const rows = transactions.map((tx) =>
      `${new Date(tx.date).toISOString().split("T")[0]},${tx.type},${tx.symbol},${tx.shares},${tx.price},${tx.total},${tx.currency},${tx.settledAmount ?? ""},${tx.settledCurrency ?? ""}`
    );
    const csv = [header, ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "trade-history.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredTransactions = transactions.filter((tx) => {
    if (filter === "ALL") return true;
    return tx.type === filter;
  });

  const totalTrades = transactions.length;
  const totalVolume = transactions.reduce((sum, tx) => sum + accountAmount(tx), 0);
  const buyTrades = transactions.filter((tx) => tx.type === "BUY").length;
  const sellTrades = transactions.filter((tx) => tx.type === "SELL").length;

  // Calculate this month's trades
  const now = new Date();
  const thisMonthTrades = transactions.filter((tx) => {
    const txDate = new Date(tx.date);
    return txDate.getMonth() === now.getMonth() && txDate.getFullYear() === now.getFullYear();
  });
  const thisMonthVolume = thisMonthTrades.reduce((sum, tx) => sum + accountAmount(tx), 0);

  // Calculate actual P/L per SELL trade by comparing to avg buy price
  // and compute average hold time from BUY→SELL pairs
  const buyHistory: Record<string, { totalCost: number; totalShares: number; firstBuyDate: Date }> = {};
  const holdTimes: number[] = [];

  // Sort chronologically (oldest first) to process buys before sells
  const chronological = [...transactions].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  const tradesWithPL = chronological.map((tx) => {
    if (tx.type === "BUY") {
      const prev = buyHistory[tx.symbol] || { totalCost: 0, totalShares: 0, firstBuyDate: new Date(tx.date) };
      buyHistory[tx.symbol] = {
        totalCost: prev.totalCost + tx.total,
        totalShares: prev.totalShares + tx.shares,
        firstBuyDate: prev.firstBuyDate,
      };
      return { ...tx, pl: 0 };
    }
    // SELL — compute P/L against average buy cost
    const buy = buyHistory[tx.symbol];
    if (!buy || buy.totalShares === 0) return { ...tx, pl: 0 };

    const avgCost = buy.totalCost / buy.totalShares;
    // Buys and sells of one symbol share a currency; the profit is converted for comparing across symbols.
    const pl = inDisplayCurrency((tx.price - avgCost) * tx.shares, tx.currency);

    // Track hold time
    const sellDate = new Date(tx.date);
    const holdDays = (sellDate.getTime() - buy.firstBuyDate.getTime()) / (1000 * 60 * 60 * 24);
    if (holdDays >= 0) holdTimes.push(holdDays);

    // Reduce tracked buy shares
    const costReduction = avgCost * tx.shares;
    buy.totalShares -= tx.shares;
    buy.totalCost -= costReduction;
    if (buy.totalShares <= 0) delete buyHistory[tx.symbol];

    return { ...tx, pl };
  });

  const sellTrades_ = tradesWithPL.filter((tx) => tx.type === "SELL" && tx.pl !== 0);
  const bestTrade = sellTrades_.length > 0
    ? sellTrades_.reduce((best, tx) => (tx.pl > best.pl ? tx : best), sellTrades_[0])
    : null;
  const worstTrade = sellTrades_.length > 0
    ? sellTrades_.reduce((worst, tx) => (tx.pl < worst.pl ? tx : worst), sellTrades_[0])
    : null;

  const avgHoldTime = holdTimes.length > 0
    ? holdTimes.reduce((sum, d) => sum + d, 0) / holdTimes.length
    : null;

  // Most traded asset
  const assetCounts = transactions.reduce((acc, tx) => {
    acc[tx.symbol] = (acc[tx.symbol] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);
  const mostTraded = Object.entries(assetCounts).sort((a, b) => b[1] - a[1])[0];

  // Table cells: the head stays put while the body scrolls; the outer cells line up with the panel head
  const th = "bg-paper-2 border-b-0 shadow-[inset_0_-1px_0_var(--color-rule)] first:pl-4 last:pr-4";
  const td = "first:pl-4 last:pr-4";

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        <PageHeader
          title="History"
          subtitle="View your complete trading activity and transactions"
          primaryButtonText="Export"
          primaryButtonIcon="download"
          onPrimaryClick={exportCSV}
        />

        {/* Metrics Row: one stat strip */}
        <div className="stat-strip">
          <MetricCard label="Total Trades" value={totalTrades.toString()} />
          <MetricCard label="Total Volume" value={formatCurrency(totalVolume, true)} />
          <MetricCard
            label="Profitable"
            value={buyTrades.toString()}
            subtext={`${((buyTrades / totalTrades) * 100).toFixed(1)}% win rate`}
          />
          <MetricCard
            label="This Month"
            value={thisMonthTrades.length.toString()}
            subtext={`${formatCurrency(thisMonthVolume, true)} volume`}
          />
        </div>

        {/* Content Row: side by side from xl, stacked below */}
        <div className="flex flex-col xl:flex-row gap-4 xl:flex-1 xl:min-h-0">
          {/* Transactions Table */}
          <section
            className="panel min-w-0 flex flex-col overflow-hidden xl:flex-1"
            aria-labelledby="history-transactions"
          >
            <div className="panel-head">
              <h2 id="history-transactions" className="panel-title">
                Transaction History
              </h2>
              <button type="button" onClick={exportCSV} className="btn btn-ghost btn-sm -mr-2">
                Export CSV
              </button>
            </div>

            {/* Filter Row */}
            <div className="px-4 pt-4 pb-2">
              <div className="seg" role="group" aria-label="Filter transactions">
                {(["ALL", "BUY", "SELL"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFilter(f)}
                    aria-pressed={filter === f}
                    className={`seg-item ${filter === f ? "is-active" : ""}`}
                  >
                    {f === "ALL" ? "All" : f === "BUY" ? "Buys" : "Sells"}
                  </button>
                ))}
              </div>
            </div>

            {/* Table: scrolls inside the panel, both ways */}
            <div className="flex-1 min-h-0 overflow-auto">
              <table className="table min-w-[34rem] max-sm:min-w-0">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th scope="col" className={th}>Date</th>
                    <th scope="col" className={th}>Type</th>
                    <th scope="col" className={th}>Asset</th>
                    <th scope="col" className={`${th} num max-sm:hidden`}>Qty</th>
                    <th scope="col" className={`${th} num max-sm:hidden`}>Price</th>
                    <th scope="col" className={`${th} num`}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTransactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className={`${td} text-xs text-ink-2 whitespace-nowrap`}>
                        {formatDate(new Date(tx.date))}
                      </td>
                      <td className={td}>
                        <span className="tag">
                          {tx.type.charAt(0) + tx.type.slice(1).toLowerCase()}
                        </span>
                      </td>
                      <td className={`${td} ticker whitespace-nowrap`}>{tx.symbol}</td>
                      <td className={`${td} num text-ink-2 max-sm:hidden`}>{tx.shares}</td>
                      <td className={`${td} num whitespace-nowrap max-sm:hidden`}>{formatCurrency(tx.price, false, { sourceCurrency: tx.currency })}</td>
                      <td className={`${td} num whitespace-nowrap`}>
                        {formatCurrency(accountAmount(tx))}
                        {tx.currency !== currency && (
                          <span className="block text-xs text-muted">
                            {formatCurrency(tx.total, false, { currency: tx.currency, convertFromUSD: false })}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Monthly Summary Panel */}
          <section
            className="panel w-full xl:w-[360px] xl:shrink-0 flex flex-col"
            aria-labelledby="history-summary"
          >
            <div className="panel-head">
              <h2 id="history-summary" className="panel-title">
                Monthly Summary
              </h2>
              <button type="button" onClick={exportCSV} className="btn btn-ghost btn-sm -mr-2">
                Export
              </button>
            </div>

            <div className="flex flex-col gap-5 flex-1 p-5">
              {/* Best Trade */}
              {bestTrade && (
                <div className="flex flex-col gap-2 pb-4 border-b border-rule">
                  <span className="label">Best Trade</span>
                  <div className="flex items-center justify-between gap-3">
                    <span className="ticker text-base">{bestTrade.symbol}</span>
                    <span className="text-base font-medium tabular-nums up">
                      +{formatCurrency(Math.abs(bestTrade.pl))}
                    </span>
                  </div>
                </div>
              )}

              {/* Worst Trade */}
              {worstTrade && (
                <div className="flex flex-col gap-2 pb-4 border-b border-rule">
                  <span className="label">Worst Trade</span>
                  <div className="flex items-center justify-between gap-3">
                    <span className="ticker text-base">{worstTrade.symbol}</span>
                    <span className="text-base font-medium tabular-nums down">
                      -{formatCurrency(Math.abs(worstTrade.pl))}
                    </span>
                  </div>
                </div>
              )}

              {/* Avg Hold Time */}
              <div className="flex flex-col gap-2 pb-4 border-b border-rule">
                <span className="label">Average Hold Time</span>
                <span className="text-base font-medium tabular-nums text-ink">
                  {avgHoldTime !== null
                    ? avgHoldTime < 1
                      ? `${Math.round(avgHoldTime * 24)} hours`
                      : `${avgHoldTime.toFixed(1)} days`
                    : "—"}
                </span>
              </div>

              {/* Most Traded */}
              {mostTraded && (
                <div className="flex flex-col gap-2">
                  <span className="label">Most Traded</span>
                  <span className="text-base font-medium tabular-nums text-ink">
                    {mostTraded[0]} ({mostTraded[1]} trades)
                  </span>
                </div>
              )}

              {/* Stats */}
              <div className="mt-auto pt-4 border-t border-rule flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="label">Buy Orders</span>
                  <span className="text-sm font-medium tabular-nums text-ink">{buyTrades}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="label">Sell Orders</span>
                  <span className="text-sm font-medium tabular-nums text-ink">{sellTrades}</span>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
