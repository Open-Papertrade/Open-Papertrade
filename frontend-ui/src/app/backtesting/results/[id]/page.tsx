"use client";

import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import {
  ArrowLeft,
  Loader2,
  FlaskConical,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import EquityCurveChart from "@/components/backtesting/EquityCurveChart";
import { currencySymbolFor } from "@/lib/utils";
import StatisticsPanel from "@/components/backtesting/StatisticsPanel";
import TradeLogTable from "@/components/backtesting/TradeLogTable";
import MonthlyReturnsHeatmap from "@/components/backtesting/MonthlyReturnsHeatmap";
import StrategySummary from "@/components/backtesting/StrategySummary";
import { getBacktest, type SavedBacktest } from "@/lib/services/backtesting/storage";

type ResultTab = "overview" | "trades" | "monthly";

// Defensive helpers — the results object may contain nulls / NaN for edge cases.
function num(v: unknown, fallback = 0): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  return fallback;
}
function fmt(v: unknown, digits = 2): string {
  const n = typeof v === "number" && Number.isFinite(v) ? v : null;
  return n === null ? "n/a" : n.toFixed(digits);
}
function fmtInt(v: unknown): string {
  const n = typeof v === "number" && Number.isFinite(v) ? v : null;
  return n === null ? "n/a" : Math.round(n).toLocaleString("en-US");
}

export default function BacktestResultsPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;

  const [backtest, setBacktest] = useState<SavedBacktest | null>(null);
  const [tab, setTab] = useState<ResultTab>("overview");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const bt = await getBacktest(id);
      if (!cancelled) {
        setBacktest(bt);
        setMounted(true);
      }
    })();
    return () => { cancelled = true; };
  }, [id]);

  if (!mounted) {
    return (
      <div className="app-shell">
        <Sidebar />
        <main className="app-main items-center justify-center">
          <div role="status" className="flex items-center justify-center">
            <Loader2 size={24} aria-hidden="true" className="animate-spin text-muted" />
            <span className="visually-hidden">Loading backtest…</span>
          </div>
        </main>
      </div>
    );
  }

  if (!backtest || !backtest.results) {
    return (
      <div className="app-shell">
        <Sidebar />
        <main className="app-main items-center justify-center">
          <div className="empty">
            <FlaskConical size={28} aria-hidden="true" className="text-muted mb-1" />
            <p className="empty-title">Backtest not found</p>
            <button
              type="button"
              onClick={() => router.push("/backtesting")}
              className="btn btn-secondary btn-sm mt-3"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              Back to Backtesting
            </button>
          </div>
        </main>
      </div>
    );
  }

  const { results, config_snapshot: config } = backtest;
  const stats = results.statistics;
  const totalReturn = num(stats.totalReturn);
  const totalReturnPct = num(stats.totalReturnPercent);
  const buyHoldPct = num(stats.buyAndHoldReturnPercent);
  const winRate = typeof stats.winRate === "number" ? stats.winRate : null;   // null: no trades
  // Runs saved before buy & hold was measured carry a placeholder 0 for it.
  const buyHoldMeasured = stats.fills === "next_open";
  const sharpe = num(stats.sharpeRatio);
  const maxDdPct = num(stats.maxDrawdownPercent);
  const maxDd = num(stats.maxDrawdown);
  const profitFactor = stats.profitFactor;   // may be Infinity, handled below
  const isPositive = totalReturn >= 0;
  // A backtest runs in the stock's own currency: rupees for an NSE stock.
  const cs = currencySymbolFor(backtest.symbol);
  const alphaPct = totalReturnPct - buyHoldPct;

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        {/* Header */}
        <header className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => router.push("/backtesting")}
            aria-label="Back to backtesting"
            title="Back to backtesting"
            className="btn btn-ghost btn-icon shrink-0 mt-0.5"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <div className="flex flex-col gap-1 min-w-0">
            <h1 className="page-title">
              {backtest.strategy_name || "Backtest Results"}
            </h1>
            <p className="page-sub flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="ticker">
                {backtest.symbol}
              </span>
              <span className="tabular-nums">
                {backtest.start_date} to {backtest.end_date}
              </span>
              <span className="tabular-nums">
                {cs}{fmtInt(backtest.initial_capital)} initial
              </span>
            </p>
          </div>
        </header>

        {/* A stock that listed after the chosen start is tested from its first price. */}
        {stats.dataStart && Date.parse(stats.dataStart) - Date.parse(backtest.start_date) > 10 * 86400000 && (
          <div className="notice notice-warn">
            {backtest.symbol}&apos;s prices start on {stats.dataStart}, so this test runs from then, not from{" "}
            {backtest.start_date}. Every figure, CAGR and buy &amp; hold included, covers the shorter period.
          </div>
        )}

        {/* Key Metrics Row */}
        <div className="stat-strip grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
          <MetricCard
            label="Total Return"
            value={`${totalReturn > 0 ? "+" : totalReturn < 0 ? "-" : ""}${cs}${fmtInt(Math.abs(totalReturn))}`}
            sub={`${isPositive ? "+" : ""}${fmt(totalReturnPct, 2)}%`}
            positive={isPositive}
            signed
          />
          <MetricCard
            label="Win Rate"
            value={winRate === null ? "No trades" : `${fmt(winRate, 1)}%`}
            sub={`${fmtInt(stats.winningTrades)}W / ${fmtInt(stats.losingTrades)}L`}
            positive={winRate !== null && winRate > 50}
          />
          <MetricCard
            label="Sharpe Ratio"
            value={fmt(sharpe, 2)}
            sub={sharpe > 1 ? "Good" : sharpe > 0.5 ? "Fair" : "Poor"}
            positive={sharpe > 1}
          />
          <MetricCard
            label="Max Drawdown"
            value={`-${fmt(maxDdPct, 1)}%`}
            sub={`-${cs}${fmtInt(Math.abs(maxDd))}`}
            positive={false}
            alwaysRed
          />
          <MetricCard
            label="Profit Factor"
            value={
              profitFactor === Infinity
                ? "∞"
                : fmt(profitFactor, 2)
            }
            sub={`${fmtInt(stats.totalTrades)} trades`}
            positive={typeof profitFactor === "number" && profitFactor > 1}
          />
          <MetricCard
            label="vs Buy & Hold"
            value={buyHoldMeasured ? `${alphaPct >= 0 ? "+" : ""}${fmt(alphaPct, 1)}%` : "n/a"}
            sub={buyHoldMeasured ? `B&H: ${buyHoldPct >= 0 ? "+" : ""}${fmt(buyHoldPct, 1)}%` : "Run again to compare"}
            positive={buyHoldMeasured && totalReturnPct >= buyHoldPct}
            signed
          />
        </div>

        {/* Tabs */}
        <div role="tablist" aria-label="Backtest results" className="tabs">
          {(["overview", "trades", "monthly"] as ResultTab[]).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`tab ${tab === t ? "is-active" : ""}`}
            >
              {t === "overview"
                ? "Overview"
                : t === "trades"
                ? `Trade Log (${results.trades.length})`
                : "Monthly Returns"}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        {tab === "overview" && (
          <div className="flex flex-col gap-6">
            {/* Equity Curve */}
            <section className="panel" aria-labelledby="bt-equity-title">
              <div className="panel-head">
                <h2 id="bt-equity-title" className="panel-title">
                  Equity curve &amp; drawdown
                </h2>
              </div>
              <div className="panel-body">
                <EquityCurveChart
                  equityCurve={results.equityCurve}
                  trades={results.trades}
                  initialCapital={backtest.initial_capital}
                  height={400}
                />
              </div>
            </section>

            <div className="flex flex-col xl:flex-row gap-6">
              {/* Statistics */}
              <section className="flex-1 min-w-0 flex flex-col gap-3">
                <h2 className="text-lg font-semibold text-ink">
                  Detailed statistics
                </h2>
                <StatisticsPanel
                  stats={stats}
                  initialCapital={backtest.initial_capital}
                  currencySymbol={cs}
                />
              </section>

              {/* Strategy Used */}
              <section className="w-full xl:w-[300px] shrink-0 flex flex-col gap-3">
                <h2 className="text-lg font-semibold text-ink">
                  Strategy used
                </h2>
                <StrategySummary config={config} />
              </section>
            </div>
          </div>
        )}

        {tab === "trades" && (
          <div className="panel overflow-hidden">
            <TradeLogTable trades={results.trades} currencySymbol={cs} />
          </div>
        )}

        {tab === "monthly" && (
          <section className="panel" aria-labelledby="bt-monthly-title">
            <div className="panel-head">
              <h2 id="bt-monthly-title" className="panel-title">
                Monthly returns heatmap
              </h2>
            </div>
            <div className="panel-body">
              <MonthlyReturnsHeatmap returns={results.monthlyReturns} />
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

// One figure in the strip. Only returns and drawdown (`signed`, `alwaysRed`) carry the up/down
// colours; rates and ratios stay in ink whatever `positive` says.
function MetricCard({
  label,
  value,
  sub,
  positive,
  alwaysRed,
  signed,
}: {
  label: string;
  value: string;
  sub: string;
  positive?: boolean;
  alwaysRed?: boolean;
  signed?: boolean;
}) {
  return (
    <div className="stat px-4">
      <span className="label">
        {label}
      </span>
      <span
        className={`text-xl font-semibold leading-tight tabular-nums whitespace-nowrap ${
          alwaysRed
            ? "down"
            : positive === undefined || !signed
            ? "text-ink"
            : positive
            ? "up"
            : "down"
        }`}
      >
        {value}
      </span>
      <span className="text-xs text-muted tabular-nums">
        {sub}
      </span>
    </div>
  );
}
