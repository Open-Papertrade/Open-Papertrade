"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Loader2,
  Brain,
  AlertCircle,
  AlertTriangle,
  Lightbulb,
  MessageSquare,
  BarChart3,
  Target,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import PageHeader from "@/components/PageHeader";
import ScoreRadar, { type ScoreData } from "@/components/coaching/ScoreRadar";
import PatternCard, { type Pattern } from "@/components/coaching/PatternCard";
import TipCard, { type Tip } from "@/components/coaching/TipCard";
import CoachChat from "@/components/coaching/CoachChat";
import { API_HOST } from "@/lib/api";
import { formatCurrency, formatWinRate, signPrefix } from "@/lib/utils";

type Tab = "overview" | "patterns" | "tips" | "chat";

interface PortfolioSummary {
  totalTrades: number;
  buys: number;
  sells: number;
  winRate: number | null;
  totalReturnPct: number;
  realizedPnl: number;
  netWorth: number;
  tradesPerWeek: number;
  avgHoldDays: number;
  avgTradeSize: number;
  holdingsCount: number;
}

// The portfolio and score blocks only carry their figures when hasData is true.
type CoachingPortfolio =
  | { hasData: false; message: string }
  | {
      hasData: true;
      summary: PortfolioSummary;
      concentration: { breakdown: Record<string, number>; maxPct: number; topHolding: string | null };
      tradingSpanDays: number;
    };

type CoachingScores =
  | { hasData: false; message: string }
  | { hasData: true; scores: ScoreData; overall: number | null; grade: string | null; gradeNote?: string | null };

// GET /api/users/coaching/dashboard/
interface DashboardData {
  portfolio: CoachingPortfolio;
  patterns: Pattern[];
  scores: CoachingScores;
  tips: Tip[];
  llmAvailable: boolean;
  model: string | null;
}

export default function CoachingPage() {
  const [tab, setTab] = useState<Tab>("overview");
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_HOST}/api/users/coaching/dashboard/`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to load coaching data");
      const d: DashboardData = await res.json();
      setData(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load coaching data");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (loading) {
    return (
      <div className="app-shell">
        <Sidebar />
        <main className="app-main items-center justify-center">
          <div role="status" className="flex flex-col items-center gap-3">
            <Loader2 size={24} aria-hidden="true" className="animate-spin text-muted" />
            <span className="text-sm text-muted">Analyzing your trading…</span>
          </div>
        </main>
      </div>
    );
  }

  if (error) {
    return (
      <div className="app-shell">
        <Sidebar />
        <main className="app-main items-center justify-center">
          <div role="alert" className="notice notice-error items-center w-full max-w-md">
            <AlertCircle size={16} aria-hidden="true" className="text-error shrink-0" />
            <p className="flex-1 min-w-0">{error}</p>
            <button type="button" onClick={loadDashboard} className="btn btn-secondary btn-sm shrink-0">
              Retry
            </button>
          </div>
        </main>
      </div>
    );
  }

  if (!data) return null;

  const { portfolio, patterns, scores, tips, llmAvailable, model } = data;
  const hasData = portfolio?.hasData;
  const summary: Partial<PortfolioSummary> = (portfolio?.hasData && portfolio.summary) || {};
  const scoreData = scores?.hasData ? scores : null;
  const warningPatterns = patterns.filter((p) => p.severity === "danger" || p.severity === "warning");
  const positivePatterns = patterns.filter((p) => p.severity === "positive");

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        <PageHeader
          title="AI Coach"
          subtitle="Personalized insights, behavioral analysis, and trading improvement"
        />

        {!hasData ? (
          <div className="panel empty py-20">
            <Brain size={28} aria-hidden="true" className="text-muted mb-1" />
            <p className="max-w-md">
              {portfolio?.message || "Make some trades to unlock coaching insights."}
            </p>
          </div>
        ) : (
          <>
            {/* Tabs: the decorative icons drop on phones so all four tabs fit at 390px. */}
            <div role="tablist" aria-label="AI Coach" className="tabs">
              {([
                { key: "overview", label: "Overview", icon: <BarChart3 size={14} aria-hidden="true" className="max-sm:hidden" /> },
                { key: "patterns", label: `Patterns (${patterns.length})`, icon: <AlertTriangle size={14} aria-hidden="true" className="max-sm:hidden" /> },
                { key: "tips", label: `Tips (${tips.length})`, icon: <Lightbulb size={14} aria-hidden="true" className="max-sm:hidden" /> },
                { key: "chat", label: "AI Chat", icon: <MessageSquare size={14} aria-hidden="true" className="max-sm:hidden" /> },
              ] as { key: Tab; label: string; icon: React.ReactNode }[]).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  onClick={() => setTab(t.key)}
                  className={`tab tabular-nums ${tab === t.key ? "is-active" : ""}`}
                >
                  {t.icon} {t.label}
                </button>
              ))}
            </div>

            {/* ── Overview Tab ── */}
            {tab === "overview" && (
              <div className="flex flex-col xl:flex-row gap-6">
                {/* Left: Stats + Quick Insights */}
                <div className="flex-1 min-w-0 flex flex-col gap-6">
                  {/* Quick Stats */}
                  <div className="stat-strip grid-cols-2 md:grid-cols-4">
                    <StatCard label="Total Trades" value={String(summary.totalTrades)} />
                    <StatCard
                      label="Win Rate"
                      value={formatWinRate(summary.winRate)}
                      positive={summary.winRate !== null && summary.winRate !== undefined && summary.winRate > 50}
                    />
                    <StatCard
                      label="Return"
                      value={`${signPrefix(summary.totalReturnPct ?? 0)}${summary.totalReturnPct ?? 0}%`}
                      positive={!summary.totalReturnPct ? undefined : summary.totalReturnPct > 0}
                      signed
                    />
                    <StatCard
                      label="Avg Hold"
                      value={`${summary.avgHoldDays}d`}
                    />
                  </div>

                  {/* Warning Patterns */}
                  {warningPatterns.length > 0 && (
                    <section className="flex flex-col gap-3">
                      <h3 className="text-lg font-semibold text-ink">
                        Areas to watch
                      </h3>
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        {warningPatterns.slice(0, 4).map((p) => (
                          <PatternCard key={p.id} pattern={p} />
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Positive Patterns */}
                  {positivePatterns.length > 0 && (
                    <section className="flex flex-col gap-3">
                      <h3 className="text-lg font-semibold text-ink">
                        What you’re doing well
                      </h3>
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        {positivePatterns.map((p) => (
                          <PatternCard key={p.id} pattern={p} />
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Top Tips */}
                  {tips.length > 0 && (
                    <section className="flex flex-col gap-3">
                      <h3 className="text-lg font-semibold text-ink">
                        Top recommendations
                      </h3>
                      <div className="flex flex-col gap-2">
                        {tips.slice(0, 3).map((tip) => (
                          <TipCard key={tip.id} tip={tip} />
                        ))}
                      </div>
                    </section>
                  )}
                </div>

                {/* Right: Score Radar */}
                <div className="w-full xl:w-[320px] shrink-0 flex flex-col gap-5">
                  {scoreData && (
                    <section className="panel" aria-labelledby="coach-score-title">
                      <div className="panel-head">
                        <h3 id="coach-score-title" className="panel-title">
                          Trading score
                        </h3>
                      </div>
                      <div className="panel-body">
                        <ScoreRadar
                          scores={scoreData.scores}
                          overall={scoreData.overall}
                          grade={scoreData.grade}
                          gradeNote={scoreData.gradeNote}
                        />
                      </div>
                    </section>
                  )}

                  {/* Portfolio Summary */}
                  <section className="panel" aria-labelledby="coach-snapshot-title">
                    <div className="panel-head">
                      <h3 id="coach-snapshot-title" className="panel-title">
                        Portfolio snapshot
                      </h3>
                    </div>
                    <div className="panel-body flex flex-col gap-2.5">
                      <SummaryRow label="Net Worth" value={formatCurrency(summary.netWorth ?? 0)} />
                      <SummaryRow label="Realized P&L" value={formatCurrency(summary.realizedPnl ?? 0)}
                        positive={summary.realizedPnl !== undefined && summary.realizedPnl >= 0} />
                      <SummaryRow label="Trades/Week" value={String(summary.tradesPerWeek)} />
                      <SummaryRow label="Holdings" value={String(summary.holdingsCount)} />
                      <SummaryRow label="Avg Trade Size" value={formatCurrency(summary.avgTradeSize ?? 0)} />
                    </div>
                  </section>

                  {/* Concentration */}
                  {portfolio.concentration?.breakdown && Object.keys(portfolio.concentration.breakdown).length > 0 && (
                    <section className="panel" aria-labelledby="coach-concentration-title">
                      <div className="panel-head">
                        <h3 id="coach-concentration-title" className="panel-title">
                          Concentration
                        </h3>
                      </div>
                      <div className="panel-body flex flex-col gap-3">
                        {Object.entries(portfolio.concentration.breakdown)
                          .sort(([, a], [, b]) => b - a)
                          .slice(0, 5)
                          .map(([sym, pct]) => (
                            <div key={sym} className="flex flex-col gap-1">
                              <div className="flex justify-between text-xs">
                                <span className="ticker">{sym}</span>
                                <span className={`tabular-nums ${pct > 30 ? "text-warn" : "text-muted"}`}>
                                  {pct}%
                                </span>
                              </div>
                              <div className="h-1.5 bg-paper-3 rounded-full overflow-hidden" aria-hidden="true">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${pct}%`,
                                    backgroundColor: pct > 30 ? "var(--color-warn)" : "var(--color-accent)",
                                  }}
                                />
                              </div>
                            </div>
                          ))}
                      </div>
                    </section>
                  )}
                </div>
              </div>
            )}

            {/* ── Patterns Tab ── */}
            {tab === "patterns" && (
              <div>
                {patterns.length === 0 ? (
                  <div className="panel empty py-16">
                    <Brain size={28} aria-hidden="true" className="text-muted mb-1" />
                    <p className="empty-title">No patterns detected yet</p>
                    <p className="text-xs text-muted">Keep trading and patterns will emerge.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
                    {patterns.map((p) => (
                      <PatternCard key={p.id} pattern={p} />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ── Tips Tab ── */}
            {tab === "tips" && (
              <div className="flex flex-col gap-3 max-w-3xl">
                {tips.map((tip) => (
                  <TipCard key={tip.id} tip={tip} />
                ))}
              </div>
            )}

            {/* ── Chat Tab ── */}
            {tab === "chat" && (
              <CoachChat available={llmAvailable} model={model} />
            )}
          </>
        )}
      </main>
    </div>
  );
}

// Only `signed` figures (returns) take the up/down colours; a rate stays in ink.
function StatCard({ label, value, positive, signed }: { label: string; value: string; positive?: boolean; signed?: boolean }) {
  return (
    <div className="stat">
      <span className="label">
        {label}
      </span>
      <span
        className={`figure-lg ${
          positive === undefined || !signed
            ? ""
            : positive
            ? "up"
            : "down"
        }`}
      >
        {value}
      </span>
    </div>
  );
}

function SummaryRow({ label, value, positive }: { label: string; value: string; positive?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs text-muted">{label}</span>
      <span
        className={`text-sm tabular-nums font-medium ${
          positive === undefined
            ? "text-ink"
            : positive
            ? "text-up"
            : "text-down"
        }`}
      >
        {value}
      </span>
    </div>
  );
}
