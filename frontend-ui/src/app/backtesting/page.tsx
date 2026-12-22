"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  FlaskConical,
  Plus,
  Copy,
  Trash2,
  ChevronRight,
  BarChart3,
  Globe,
  Lock,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import PageHeader from "@/components/PageHeader";
import {
  getStrategies,
  getBacktests,
  deleteStrategy,
  saveStrategy,
  type SavedStrategy,
  type BacktestListEntry,
} from "@/lib/services/backtesting/storage";
import { STRATEGY_TEMPLATES } from "@/lib/services/backtesting/templates";

type Tab = "strategies" | "templates" | "results";

// Shown in a cell when a backtest has no value for a statistic.
const NA = "n/a";

// "MEAN REVERSION" -> "Mean reversion": template categories read as sentence case.
function sentence(v: string): string {
  return v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();
}

export default function BacktestingPage() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("strategies");
  const [strategies, setStrategies] = useState<SavedStrategy[]>([]);
  const [backtests, setBacktests] = useState<BacktestListEntry[]>([]);
  const [mounted, setMounted] = useState(false);
  // Lists that failed to load, so an outage doesn't read as "you have nothing saved".
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const failed: string[] = [];
      const [s, b] = await Promise.all([
        getStrategies().catch(() => { failed.push("strategies"); return [] as SavedStrategy[]; }),
        getBacktests().catch(() => { failed.push("past backtests"); return [] as BacktestListEntry[]; }),
      ]);
      if (!cancelled) {
        setStrategies(s);
        setBacktests(b);
        setLoadErrors(failed);
        setMounted(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const handleDelete = async (id: string) => {
    await deleteStrategy(id);
    setStrategies(await getStrategies());
  };

  const cloneTemplate = async (idx: number) => {
    const template = STRATEGY_TEMPLATES[idx];
    if (!template) return;
    const saved = await saveStrategy({
      name: template.name,
      description: template.description,
      config: template.config,
    });
    router.push(`/backtesting/builder?id=${saved.id}`);
  };

  const fmt = (n: number, d = 1) => `${n >= 0 ? "+" : ""}${n.toFixed(d)}%`;

  if (!mounted) return null;

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        <PageHeader
          title="Backtesting"
          subtitle="Build, test, and optimize trading strategies against historical data"
          primaryButtonText="New Strategy"
          primaryButtonIcon="plus"
          onPrimaryClick={() => router.push("/backtesting/builder")}
        />

        {loadErrors.length > 0 && (
          <div role="alert" className="notice notice-error">
            Your {loadErrors.join(" and ")} didn&apos;t load. What&apos;s below may be incomplete; refresh to try again.
          </div>
        )}

        {/* Tabs */}
        <div role="tablist" aria-label="Backtesting" className="tabs">
          {(["strategies", "templates", "results"] as Tab[]).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`tab tabular-nums ${tab === t ? "is-active" : ""}`}
            >
              {t === "strategies"
                ? `My Strategies${strategies.length > 0 ? ` (${strategies.length})` : ""}`
                : t === "templates"
                ? "Templates"
                : `Past Results${backtests.length > 0 ? ` (${backtests.length})` : ""}`}
            </button>
          ))}
        </div>

        {/* My Strategies */}
        {tab === "strategies" && (
          <div>
            {strategies.length === 0 ? (
              <div className="panel empty py-16">
                <FlaskConical size={28} aria-hidden="true" className="text-muted mb-1" />
                <p className="empty-title">No strategies yet</p>
                <p className="text-xs text-muted">Create one or clone a template.</p>
                <div className="flex flex-wrap justify-center gap-2 mt-3">
                  <button
                    type="button"
                    onClick={() => router.push("/backtesting/builder")}
                    className="btn btn-secondary btn-sm"
                  >
                    <Plus size={14} aria-hidden="true" /> Build From Scratch
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab("templates")}
                    className="btn btn-ghost btn-sm"
                  >
                    <Copy size={14} aria-hidden="true" /> Browse Templates
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
                {strategies.map((s) => (
                  <div
                    key={s.id}
                    className="panel p-5 flex flex-col gap-3 hover:border-rule-2 transition-colors group cursor-pointer"
                    onClick={() =>
                      router.push(`/backtesting/builder?id=${s.id}`)
                    }
                  >
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-ink group-hover:underline underline-offset-4">
                        {s.name}
                      </h3>
                      <p className="text-xs text-muted mt-0.5 line-clamp-2">
                        {s.description || "No description"}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {s.config.indicators.map((ind) => (
                        <span
                          key={ind.id}
                          className="tag"
                        >
                          {ind.type}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center justify-between gap-3 mt-auto pt-2 border-t border-rule">
                      <span className="text-xs text-muted tabular-nums">
                        Updated{" "}
                        {new Date(s.updated_at).toLocaleDateString()}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(s.id);
                        }}
                        aria-label={`Delete ${s.name}`}
                        title="Delete strategy"
                        className="btn btn-ghost btn-icon hover:text-error opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Templates */}
        {tab === "templates" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
            {STRATEGY_TEMPLATES.map((t, i) => (
              <div
                key={i}
                className="panel p-5 flex flex-col gap-3"
              >
                <div className="flex flex-col gap-1.5">
                  <h3 className="text-sm font-semibold text-ink">
                    {t.name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="tag">
                      {sentence(t.category.replace("_", " "))}
                    </span>
                    <span className="tag">
                      {t.difficulty}
                    </span>
                  </div>
                </div>
                <p className="text-sm text-ink-2 flex-1">
                  {t.description}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {t.config.indicators.map((ind) => (
                    <span
                      key={ind.id}
                      className="tag tabular-nums"
                    >
                      {ind.type}({Object.values(ind.params).join(",")})
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => cloneTemplate(i)}
                  className="btn btn-secondary btn-sm btn-block"
                >
                  <Copy size={14} aria-hidden="true" /> Use This Template
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Past Results */}
        {tab === "results" && (
          <div>
            {backtests.length === 0 ? (
              <div className="panel empty py-16">
                <BarChart3 size={28} aria-hidden="true" className="text-muted mb-1" />
                <p className="empty-title">No backtests run yet</p>
                <p className="text-xs text-muted">Create a strategy and test it.</p>
              </div>
            ) : (
              <div className="panel overflow-x-auto">
                <table className="table min-w-[48rem]">
                  <thead>
                    <tr>
                      <th scope="col">Strategy</th>
                      <th scope="col">Symbol</th>
                      <th scope="col">Period</th>
                      <th scope="col" className="num">Return</th>
                      <th scope="col" className="num">Win rate</th>
                      <th scope="col" className="num">Trades</th>
                      <th scope="col" className="num">Sharpe</th>
                      <th scope="col" className="num">Max DD</th>
                      <th scope="col"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {backtests.map((bt) => {
                      const s = bt.summary_stats;
                      const ret = s?.totalReturnPercent;
                      const win = s?.winRate;
                      const sharpe = s?.sharpeRatio;
                      const dd = s?.maxDrawdownPercent;
                      return (
                        <tr
                          key={bt.id}
                          onClick={() =>
                            router.push(`/backtesting/results/${bt.id}`)
                          }
                          className="hover:bg-paper-3 cursor-pointer transition-colors group"
                        >
                          <td className="font-medium">
                            <span className="block max-w-[18rem] truncate">
                              {bt.strategy_name}
                            </span>
                          </td>
                          <td>
                            <span className="ticker">{bt.symbol}</span>
                          </td>
                          <td className="text-muted whitespace-nowrap">
                            {bt.start_date.slice(0, 7)} to{" "}
                            {bt.end_date.slice(0, 7)}
                          </td>
                          <td
                            className={`num font-medium ${
                              typeof ret !== "number"
                                ? "text-muted"
                                : ret >= 0
                                ? "text-up"
                                : "text-down"
                            }`}
                          >
                            {typeof ret === "number" ? fmt(ret) : NA}
                          </td>
                          <td className="num text-ink-2">
                            {typeof win === "number" ? `${win.toFixed(0)}%` : NA}
                          </td>
                          <td className="num text-ink-2">
                            {s?.totalTrades ?? NA}
                          </td>
                          <td className="num text-ink-2">
                            {typeof sharpe === "number" ? sharpe.toFixed(2) : NA}
                          </td>
                          <td className={`num ${typeof dd === "number" ? "text-down" : "text-muted"}`}>
                            {typeof dd === "number" ? `-${dd.toFixed(1)}%` : NA}
                          </td>
                          <td className="num">
                            <ChevronRight
                              size={14}
                              aria-hidden="true"
                              className="inline-block text-muted group-hover:text-ink transition-colors"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
