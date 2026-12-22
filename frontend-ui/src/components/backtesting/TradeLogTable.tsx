"use client";

import { useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import type { BacktestTradeEntry } from "@/types/backtesting";

interface Props {
  trades: BacktestTradeEntry[];
  /** The tested stock's currency sign. */
  currencySymbol?: string;
}

type SortKey = "entryDate" | "exitDate" | "pnl" | "pnlPercent" | "holdingBars";

// Shown in a cell when the backend sent no usable value.
const NA = "n/a";

// Defensive formatters — the backend sometimes returns null / NaN for edge-case trades.
function toNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}
function fmt(v: unknown, digits = 2): string {
  const n = toNum(v);
  return n === null ? "—" : n.toFixed(digits);
}
function fmtSigned(v: unknown, digits = 2): string {
  const n = toNum(v);
  if (n === null) return "—";
  return `${n >= 0 ? "+" : ""}${n.toFixed(digits)}`;
}
function pnlIsPositive(v: unknown): boolean {
  const n = toNum(v);
  return n !== null && n >= 0;
}
function safeStr(v: unknown): string {
  return typeof v === "string" && v.trim() ? v : "";
}
// "STOP_LOSS" -> "Stop loss": enum values read as sentence case in the table.
function sentence(v: string): string {
  const s = v.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

export default function TradeLogTable({ trades, currencySymbol = "$" }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>("entryDate");
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(0);
  const perPage = 20;

  const sorted = [...trades].sort((a, b) => {
    let cmp = 0;
    switch (sortKey) {
      case "entryDate":
        cmp = safeStr(a.entryDate).localeCompare(safeStr(b.entryDate));
        break;
      case "exitDate":
        cmp = safeStr(a.exitDate).localeCompare(safeStr(b.exitDate));
        break;
      case "pnl":
        cmp = (toNum(a.pnl) ?? 0) - (toNum(b.pnl) ?? 0);
        break;
      case "pnlPercent":
        cmp = (toNum(a.pnlPercent) ?? 0) - (toNum(b.pnlPercent) ?? 0);
        break;
      case "holdingBars":
        cmp = (toNum(a.holdingBars) ?? 0) - (toNum(b.holdingBars) ?? 0);
        break;
    }
    return sortAsc ? cmp : -cmp;
  });

  const paged = sorted.slice(page * perPage, (page + 1) * perPage);
  const totalPages = Math.ceil(trades.length / perPage);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const exportCsv = () => {
    const header =
      "Entry Date,Exit Date,Direction,Entry Price,Exit Price,Shares,P/L ($),P/L (%),Exit Reason,Holding Days\n";
    const rows = trades
      .map((t) =>
        [
          safeStr(t.entryDate),
          safeStr(t.exitDate),
          safeStr(t.direction),
          fmt(t.entryPrice, 2),
          fmt(t.exitPrice, 2),
          toNum(t.shares) ?? "",
          fmt(t.pnl, 2),
          fmt(t.pnlPercent, 2),
          safeStr(t.exitReason),
          toNum(t.holdingBars) ?? "",
        ].join(",")
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "backtest_trades.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  // A sortable column head. Called as a function (not rendered as a component) so the
  // button keeps focus when the sort changes.
  const sortHeader = (label: string, field: SortKey, align: "left" | "right" = "left") => (
    <th
      scope="col"
      className={align === "right" ? "num" : undefined}
      aria-sort={sortKey === field ? (sortAsc ? "ascending" : "descending") : undefined}
    >
      <button
        type="button"
        onClick={() => toggleSort(field)}
        className={`inline-flex items-center gap-1 rounded-sm font-medium transition-colors hover:text-ink ${
          sortKey === field ? "text-ink-2" : "text-muted"
        }`}
      >
        {label}
        {sortKey === field && (
          <ChevronDown
            size={12}
            aria-hidden="true"
            className={`transition-transform ${sortAsc ? "rotate-180" : ""}`}
          />
        )}
      </button>
    </th>
  );

  return (
    <div>
      <div className="panel-head">
        <span className="text-sm text-muted tabular-nums">
          {trades.length} trades
        </span>
        <button
          type="button"
          onClick={exportCsv}
          className="btn btn-secondary btn-sm"
        >
          <Download size={14} aria-hidden="true" /> CSV
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="table min-w-[56rem]">
          <thead>
            <tr>
              {sortHeader("Entry", "entryDate")}
              {sortHeader("Exit", "exitDate")}
              <th scope="col">Dir</th>
              <th scope="col" className="num">Entry price</th>
              <th scope="col" className="num">Exit price</th>
              <th scope="col" className="num">Shares</th>
              {sortHeader("P/L $", "pnl", "right")}
              {sortHeader("P/L %", "pnlPercent", "right")}
              <th scope="col">Reason</th>
              {sortHeader("Days", "holdingBars", "right")}
            </tr>
          </thead>
          <tbody>
            {paged.map((t, i) => {
              const pnlPos = pnlIsPositive(t.pnl);
              const pnlPctPos = pnlIsPositive(t.pnlPercent);
              const direction = safeStr(t.direction);
              const exitReason = safeStr(t.exitReason);
              return (
                <tr
                  key={i}
                  className="hover:bg-paper-3 transition-colors"
                >
                  <td className="text-ink-2 whitespace-nowrap">
                    {safeStr(t.entryDate) || NA}
                  </td>
                  <td className="text-ink-2 whitespace-nowrap">
                    {safeStr(t.exitDate) || NA}
                  </td>
                  <td>
                    {direction ? (
                      <span className="tag">{sentence(direction)}</span>
                    ) : (
                      <span className="text-muted">{NA}</span>
                    )}
                  </td>
                  <td className="num">
                    {toNum(t.entryPrice) === null ? <span className="text-muted">{NA}</span> : `${currencySymbol}${fmt(t.entryPrice, 2)}`}
                  </td>
                  <td className="num">
                    {toNum(t.exitPrice) === null ? <span className="text-muted">{NA}</span> : `${currencySymbol}${fmt(t.exitPrice, 2)}`}
                  </td>
                  <td className="num">
                    {toNum(t.shares) ?? <span className="text-muted">{NA}</span>}
                  </td>
                  <td
                    className={`num font-medium ${
                      pnlPos
                        ? "text-up"
                        : toNum(t.pnl) === null
                        ? "text-muted"
                        : "text-down"
                    }`}
                  >
                    {toNum(t.pnl) === null ? NA : `${pnlPos ? "+" : ""}$${fmt(t.pnl, 2)}`}
                  </td>
                  <td
                    className={`num font-medium ${
                      pnlPctPos
                        ? "text-up"
                        : toNum(t.pnlPercent) === null
                        ? "text-muted"
                        : "text-down"
                    }`}
                  >
                    {toNum(t.pnlPercent) === null
                      ? NA
                      : `${fmtSigned(t.pnlPercent, 2)}%`}
                  </td>
                  <td className="text-ink-2 whitespace-nowrap">
                    {exitReason ? sentence(exitReason) : <span className="text-muted">{NA}</span>}
                  </td>
                  <td className="num text-muted">
                    {toNum(t.holdingBars) !== null ? `${toNum(t.holdingBars)}d` : NA}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 px-4 py-3 border-t border-rule">
          <button
            type="button"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
            className="btn btn-secondary btn-sm"
          >
            Prev
          </button>
          <span className="text-xs text-muted tabular-nums">
            {page + 1} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages - 1}
            onClick={() => setPage(page + 1)}
            className="btn btn-secondary btn-sm"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
