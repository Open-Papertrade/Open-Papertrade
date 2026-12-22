"use client";

import {
  TrendingUp,
  TrendingDown,
  BarChart3,
  Target,
  Shield,
  Clock,
  Percent,
  Zap,
} from "lucide-react";
import type { BacktestStatistics } from "@/types/backtesting";

interface Props {
  stats: BacktestStatistics;
  initialCapital: number;
  /** The tested stock's currency sign: a backtest runs in the stock's own currency. */
  currencySymbol?: string;
}

interface StatItem {
  label: string;
  value: string;
  pct?: string;
  positive?: boolean;
  signed?: boolean;
}

interface StatSection {
  title: string;
  icon: React.ReactNode;
  items: StatItem[];
}

function fmt(val: number, decimals = 2): string {
  return val.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export default function StatisticsPanel({ stats, initialCapital, currencySymbol = "$" }: Props) {
  // The minus goes before the sign: "-₹1.2K", not "₹-1.2K".
  const fmtDollar = (val: number): string => {
    const abs = Math.abs(val);
    const minus = val < 0 ? "-" : "";
    if (abs >= 1e6) return `${minus}${currencySymbol}${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${minus}${currencySymbol}${(abs / 1e3).toFixed(1)}K`;
    return `${minus}${currencySymbol}${fmt(abs)}`;
  };
  // `signed` marks the returns and P/L figures: only those carry the up/down colours.
  // Ratios, counts and rates stay in ink whatever `positive` says.
  const sections: StatSection[] = [
    {
      title: "Returns",
      icon: <TrendingUp size={14} aria-hidden="true" />,
      items: [
        { label: "Total Return", value: fmtDollar(stats.totalReturn), pct: `${stats.totalReturnPercent >= 0 ? "+" : ""}${fmt(stats.totalReturnPercent)}%`, positive: stats.totalReturn >= 0, signed: true },
        { label: "CAGR", value: `${fmt(stats.cagr)}%`, positive: stats.cagr >= 0, signed: true },
        // Runs saved before buy & hold was measured carry a placeholder 0 there.
        ...(stats.fills === "next_open" ? [
          { label: "Buy & Hold", value: `${stats.buyAndHoldReturnPercent >= 0 ? "+" : ""}${fmt(stats.buyAndHoldReturnPercent)}%`, positive: stats.buyAndHoldReturnPercent >= 0, signed: true },
          { label: "vs Buy & Hold", value: `${stats.totalReturnPercent - stats.buyAndHoldReturnPercent >= 0 ? "+" : ""}${fmt(stats.totalReturnPercent - stats.buyAndHoldReturnPercent)}%`, positive: stats.totalReturnPercent >= stats.buyAndHoldReturnPercent, signed: true },
        ] : [
          { label: "Buy & Hold", value: "Not measured" },
        ]),
      ],
    },
    {
      title: "Risk",
      icon: <Shield size={14} aria-hidden="true" />,
      items: [
        { label: "Sharpe Ratio", value: fmt(stats.sharpeRatio), positive: stats.sharpeRatio > 1 },
        { label: "Sortino Ratio", value: fmt(stats.sortinoRatio), positive: stats.sortinoRatio > 1 },
        { label: "Max Drawdown", value: `${fmt(stats.maxDrawdownPercent)}%`, positive: false },
        { label: "Max DD ($)", value: fmtDollar(stats.maxDrawdown), positive: false },
      ],
    },
    {
      title: "Trades",
      icon: <BarChart3 size={14} aria-hidden="true" />,
      items: [
        { label: "Total Trades", value: String(stats.totalTrades) },
        { label: "Winning", value: String(stats.winningTrades), positive: true },
        { label: "Losing", value: String(stats.losingTrades), positive: false },
        { label: "Win Rate", value: stats.winRate === null ? "No trades" : `${fmt(stats.winRate, 1)}%`, positive: (stats.winRate ?? 0) > 50 },
      ],
    },
    {
      title: "Performance",
      icon: <Target size={14} aria-hidden="true" />,
      items: [
        { label: "Profit Factor", value: stats.profitFactor === Infinity ? "∞" : fmt(stats.profitFactor), positive: stats.profitFactor > 1 },
        { label: "Avg Win", value: `+${fmtDollar(stats.avgWin)} (${fmt(stats.avgWinPercent, 1)}%)`, positive: true, signed: true },
        { label: "Avg Loss", value: `-${fmtDollar(stats.avgLoss)} (${fmt(stats.avgLossPercent, 1)}%)`, positive: false, signed: true },
        { label: "Expectancy", value: fmtDollar(stats.totalTrades > 0 ? stats.totalReturn / stats.totalTrades : 0), positive: stats.totalReturn > 0, signed: true },
      ],
    },
    {
      title: "Extremes",
      icon: <Zap size={14} aria-hidden="true" />,
      items: [
        { label: "Largest Win", value: fmtDollar(stats.largestWin), positive: true, signed: true },
        { label: "Largest Loss", value: fmtDollar(stats.largestLoss), positive: false, signed: true },
        { label: "Max Consec. Wins", value: String(stats.consecutiveWins), positive: true },
        { label: "Max Consec. Losses", value: String(stats.consecutiveLosses), positive: false },
      ],
    },
    {
      title: "Timing",
      icon: <Clock size={14} aria-hidden="true" />,
      items: [
        { label: "Avg Hold Time", value: `${fmt(stats.avgHoldingBars, 0)} days` },
        { label: "Exposure", value: `${fmt(stats.exposurePercent, 1)}%` },
        { label: "Initial Capital", value: fmtDollar(initialCapital) },
        { label: "Final Equity", value: fmtDollar(initialCapital + stats.totalReturn), positive: stats.totalReturn >= 0 },
      ],
    },
  ];
  if (stats.costs) {
    sections.push({
      title: "Costs",
      icon: <Percent size={14} aria-hidden="true" />,
      items: [
        { label: "Commission", value: `${fmt(stats.costs.commissionPercent, 2)}% a fill` },
        { label: "Slippage", value: `${fmt(stats.costs.slippagePercent, 2)}% a market fill` },
        { label: "Commission paid", value: fmtDollar(stats.costs.commissionPaid) },
      ],
    });
  }

  return (
    <div className="flex flex-col gap-3">
    <p className="text-xs text-muted">
      {stats.fills === "next_open"
        ? "Signals are read on a day's close and filled at the next day's open, after costs. Buy & hold pays the same costs."
        : "This run is from before fills moved to the next day's open and costs were counted, so it reads better than it would now. Run it again for a like-for-like result."}
    </p>
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {sections.map((section) => (
        <div
          key={section.title}
          className="panel p-4 flex flex-col gap-3"
        >
          <div className="flex items-center gap-2">
            <span className="text-muted">{section.icon}</span>
            <h3 className="panel-title">
              {section.title}
            </h3>
          </div>
          <div className="flex flex-col gap-2">
            {section.items.map((item) => (
              <div
                key={item.label}
                className="flex items-baseline justify-between gap-3"
              >
                <span className="text-xs text-muted">
                  {item.label}
                </span>
                <span
                  className={`text-sm tabular-nums font-medium text-right ${
                    // Up/down only on signed figures; unsigned values (drawdown included) stay ink.
                    item.positive === undefined || !item.signed
                      ? "text-ink"
                      : item.positive
                      ? "text-up"
                      : "text-down"
                  }`}
                >
                  {item.value}
                  {"pct" in item && (
                    <span className="ml-1 text-xs opacity-75">
                      {item.pct}
                    </span>
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
    </div>
  );
}
