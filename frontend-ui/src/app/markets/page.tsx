"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import Sidebar from "@/components/Sidebar";
import PageHeader from "@/components/PageHeader";
import MetricCard from "@/components/MetricCard";
import { usePortfolio } from "@/context/PortfolioContext";
import { stockAPI, StockQuote } from "@/lib/api";
import { formatCurrency, formatPercent } from "@/lib/utils";

export default function MarketsPage() {
  const { stocks, crypto, addToWatchlist, watchlist, market } = usePortfolio();
  const [indices, setIndices] = useState<StockQuote[]>([]);

  // Fetch market indices whenever the market changes
  useEffect(() => {
    stockAPI.getIndices(market).then((res) => {
      setIndices(res.indices);
    }).catch((err) => {
      console.error("Failed to fetch indices:", err);
    });
  }, [market]);

  const allAssets = [...stocks, ...crypto];

  // Sort by change percent for gainers/losers
  const sortedByChange = [...allAssets].sort((a, b) => b.changePercent - a.changePercent);
  const gainers = sortedByChange.slice(0, 3);
  const losers = sortedByChange.slice(-3).reverse();

  const btcIndex = crypto.find((c) => c.symbol === "BTC");

  const isInWatchlist = (symbol: string) => watchlist.some((w) => w.symbol === symbol);

  const quietLink = "text-xs font-medium text-ink-2 hover:text-ink hover:underline underline-offset-4 rounded-sm";
  // Table cells: the head stays put while the body scrolls; the outer cells line up with the panel head;
  // on phones the symbol column stays pinned while the rest scrolls beside it
  const th = "bg-paper-2 border-b-0 shadow-[inset_0_-1px_0_var(--color-rule)] first:pl-4 last:pr-4 max-sm:first:sticky max-sm:first:left-0 max-sm:first:z-[1] max-sm:first:shadow-[inset_0_-1px_0_var(--color-rule),inset_-1px_0_0_var(--color-rule)]";
  const td = "first:pl-4 last:pr-4 max-sm:first:sticky max-sm:first:left-0 max-sm:first:z-[1] max-sm:first:bg-paper-2 max-sm:first:shadow-[inset_-1px_0_0_var(--color-rule)]";

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        <PageHeader
          title="Markets"
          subtitle="Track global markets and discover trading opportunities"
        />

        {/* Metrics Row: one stat strip */}
        <div className="stat-strip">
          {indices.map((idx) => (
            <MetricCard
              key={idx.symbol}
              label={idx.symbol}
              value={idx.price.toLocaleString()}
              change={formatPercent(idx.changePercent)}
              isPositive={idx.changePercent >= 0}
            />
          ))}
          <MetricCard
            label="Bitcoin"
            value={btcIndex ? formatCurrency(btcIndex.price, false, { sourceCurrency: btcIndex.currency || 'USD' }) : "—"}
            change={btcIndex ? formatPercent(btcIndex.changePercent) : undefined}
            isPositive={btcIndex ? btcIndex.changePercent >= 0 : true}
          />
        </div>

        {/* Content Row: side by side from xl, stacked below */}
        <div className="flex flex-col xl:flex-row gap-4 xl:flex-1 xl:min-h-0">
          {/* Popular Stocks Table */}
          <section
            className="panel min-w-0 flex flex-col overflow-hidden xl:flex-1"
            aria-labelledby="markets-popular"
          >
            <div className="panel-head">
              <h2 id="markets-popular" className="panel-title">
                Popular Stocks
              </h2>
              <Link href="/watchlist" className={quietLink}>
                View all
              </Link>
            </div>

            {/* Table: scrolls inside the panel, both ways */}
            <div className="flex-1 min-h-0 overflow-auto">
              <table className="table min-w-[38rem] max-sm:min-w-0">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th scope="col" className={th}>Symbol</th>
                    <th scope="col" className={`${th} max-sm:hidden`}>Name</th>
                    <th scope="col" className={`${th} num`}>Price</th>
                    <th scope="col" className={`${th} num`}>Change</th>
                    <th scope="col" className={`${th} num`}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {stocks.map((stock) => (
                    <tr key={stock.symbol}>
                      <td className={`${td} ticker whitespace-nowrap`}>{stock.symbol}</td>
                      <td className={`${td} text-ink-2 max-sm:hidden`}>{stock.name}</td>
                      <td className={`${td} num whitespace-nowrap`}>
                        {formatCurrency(stock.price, false, { sourceCurrency: stock.currency || 'USD' })}
                      </td>
                      <td
                        className={`${td} num whitespace-nowrap ${
                          stock.changePercent >= 0 ? "text-up" : "text-down"
                        }`}
                      >
                        {formatPercent(stock.changePercent)}
                      </td>
                      <td className={`${td} num`}>
                        {/* Trade stays in the right-hand column; the add button sits before it when shown */}
                        <div className="flex items-center justify-end gap-1">
                          {!isInWatchlist(stock.symbol) && (
                            <button
                              type="button"
                              onClick={() => addToWatchlist(stock.symbol)}
                              title="Add to watchlist"
                              aria-label={`Add ${stock.symbol} to watchlist`}
                              className="btn btn-ghost btn-icon"
                            >
                              <Plus size={14} aria-hidden="true" />
                            </button>
                          )}
                          <Link href="/trade" className="btn btn-secondary btn-sm">
                            Trade
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Top Movers Panel */}
          <section
            className="panel w-full xl:w-[360px] xl:shrink-0 flex flex-col overflow-hidden"
            aria-labelledby="markets-movers"
          >
            <div className="panel-head">
              <h2 id="markets-movers" className="panel-title">
                Top Movers
              </h2>
              <Link href="/watchlist" className={quietLink}>
                View all
              </Link>
            </div>

            <div className="flex flex-col gap-6 flex-1 min-h-0 overflow-auto p-5">
              {/* Gainers */}
              <div className="flex flex-col gap-3">
                <span className="label">Gainers</span>
                {gainers.map((item) => (
                  <div key={item.symbol} className="flex items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="ticker text-sm">{item.symbol}</span>
                      <span className="text-xs text-muted truncate">{item.name}</span>
                    </div>
                    <span className={`tag tabular-nums ${item.changePercent >= 0 ? "tag-up" : "tag-down"}`}>
                      {formatPercent(item.changePercent)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Losers */}
              <div className="flex flex-col gap-3">
                <span className="label">Losers</span>
                {losers.map((item) => (
                  <div key={item.symbol} className="flex items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="ticker text-sm">{item.symbol}</span>
                      <span className="text-xs text-muted truncate">{item.name}</span>
                    </div>
                    <span className={`tag tabular-nums ${item.changePercent >= 0 ? "tag-up" : "tag-down"}`}>
                      {formatPercent(item.changePercent)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
