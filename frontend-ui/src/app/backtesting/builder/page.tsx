"use client";

import { useState, useEffect, useCallback, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Save,
  Play,
  Loader2,
  Search,
  AlertCircle,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import IndicatorSelector from "@/components/backtesting/IndicatorSelector";
import ConditionBuilder from "@/components/backtesting/ConditionBuilder";
import { currencySymbolFor } from "@/lib/utils";
import PositionSizingPanel from "@/components/backtesting/PositionSizingPanel";
import StrategySummary from "@/components/backtesting/StrategySummary";
import {
  getStrategy,
  saveStrategy,
  runAndSaveBacktest,
} from "@/lib/services/backtesting/storage";
import type {
  StrategyConfig,
  IndicatorConfig,
  ConditionGroup,
  PositionSizingConfig,
  StopLossConfig,
  TakeProfitConfig,
  TradeDirection,
} from "@/types/backtesting";
import { DEFAULT_COSTS } from "@/types/backtesting";

const DEFAULT_CONFIG: StrategyConfig = {
  indicators: [],
  entryConditions: { logic: "AND", rules: [] },
  exitConditions: { logic: "AND", rules: [] },
  positionSizing: { method: "PERCENT_PORTFOLIO", value: 10 },
  tradeDirection: "LONG",
  costs: DEFAULT_COSTS,
};

// The editable title and description sit flush with the page; a tint on hover says they can be edited.
// Inline-edit fields: a constant underline in the field colour says they can be typed into.
const inlineEdit =
  "w-full bg-transparent border-0 border-b border-field rounded-none px-0 pb-1 hover:border-ink-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus placeholder:text-muted transition-colors";
// Compact number fields for the advanced settings.
const compactField = "field w-20 h-8 min-h-8 px-2 text-xs tabular-nums";

export default function StrategyBuilderPageWrapper() {
  return (
    <Suspense>
      <StrategyBuilderPage />
    </Suspense>
  );
}

function StrategyBuilderPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get("id");

  const [name, setName] = useState("My Strategy");
  const [description, setDescription] = useState("");
  const [config, setConfig] = useState<StrategyConfig>(DEFAULT_CONFIG);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [saved, setSaved] = useState(false);
  const [strategyId, setStrategyId] = useState<string | null>(editId);
  const [error, setError] = useState<string | null>(null);

  // Backtest params
  const [symbol, setSymbol] = useState("AAPL");
  const [startDate, setStartDate] = useState("2023-01-01");
  const [endDate, setEndDate] = useState("2024-12-31");
  const [initialCapital, setInitialCapital] = useState(100000);

  // Load strategy if editing
  useEffect(() => {
    if (!editId) return;
    let cancelled = false;
    (async () => {
      const strategy = await getStrategy(editId);
      if (cancelled || !strategy) return;
      setName(strategy.name);
      setDescription(strategy.description);
      setConfig(strategy.config);
      setStrategyId(strategy.id);
    })();
    return () => { cancelled = true; };
  }, [editId]);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      const result = await saveStrategy({
        id: strategyId || undefined,
        name,
        description,
        config,
      });
      setStrategyId(result.id);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError((e instanceof Error && e.message) || "Failed to save strategy");
    }
    setSaving(false);
  }, [name, description, config, strategyId]);

  const handleRunBacktest = async () => {
    if (config.indicators.length === 0) {
      setError("Add at least one indicator.");
      return;
    }
    if (config.entryConditions.rules.length === 0) {
      setError("Add at least one entry condition.");
      return;
    }
    if (config.exitConditions.rules.length === 0) {
      setError("Add at least one exit condition.");
      return;
    }

    setError(null);
    setRunning(true);

    try {
      // Save strategy first so we can pass its id to the run endpoint
      const savedStrat = await saveStrategy({
        id: strategyId || undefined,
        name,
        description,
        config,
      });
      setStrategyId(savedStrat.id);

      // Single call: server runs, persists, returns the saved id + results.
      const bt = await runAndSaveBacktest({
        strategy_id: savedStrat.id,
        strategy_name: name,
        symbol: symbol.toUpperCase(),
        start_date: startDate,
        end_date: endDate,
        initial_capital: initialCapital,
        config,
      });

      router.push(`/backtesting/results/${bt.id}`);
    } catch (e) {
      setError((e instanceof Error && e.message) || "Backtest failed");
    }
    setRunning(false);
  };

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="flex items-start gap-3 flex-1 min-w-[min(100%,18rem)]">
            <button
              type="button"
              onClick={() => router.push("/backtesting")}
              aria-label="Back to backtesting"
              title="Back to backtesting"
              className="btn btn-ghost btn-icon shrink-0 mt-0.5"
            >
              <ArrowLeft size={18} aria-hidden="true" />
            </button>
            <div className="flex flex-col gap-1 flex-1 min-w-0">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label="Strategy name"
                className={`page-title ${inlineEdit}`}
                placeholder="Strategy Name"
              />
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                aria-label="Strategy description"
                className={`page-sub ${inlineEdit}`}
                placeholder="Add a description…"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="btn btn-secondary"
            >
              {saving ? (
                <Loader2 size={16} aria-hidden="true" className="animate-spin" />
              ) : (
                <Save size={16} aria-hidden="true" />
              )}
              {saved ? "Saved!" : "Save"}
            </button>
            <button
              type="button"
              onClick={handleRunBacktest}
              disabled={running}
              className="btn btn-primary"
            >
              {running ? (
                <Loader2 size={16} aria-hidden="true" className="animate-spin" />
              ) : (
                <Play size={16} aria-hidden="true" />
              )}
              {running ? "Running…" : "Run Backtest"}
            </button>
          </div>
        </header>

        {/* Error */}
        {error && (
          <div role="alert" className="notice notice-error">
            <AlertCircle size={16} aria-hidden="true" className="text-error shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Content: two scrolling columns on wide screens, one column below */}
        <div className="flex flex-col xl:flex-row gap-6 xl:flex-1 xl:min-h-0">
          {/* Left: Strategy Builder */}
          <div className="xl:flex-1 min-w-0 space-y-5 xl:overflow-auto xl:pr-2">
            {/* Trade Direction */}
            <section className="panel p-5 flex flex-col gap-3">
              <h3 className="panel-title">
                Trade Direction
              </h3>
              <div className="seg w-full max-[22.5rem]:flex-col">
                {/* The engine holds one position at a time, long or short, so there is no "both".
                    Strategies saved with BOTH have always run long. */}
                {(["LONG", "SHORT"] as TradeDirection[]).map((dir) => {
                  const active = (config.tradeDirection === "BOTH" ? "LONG" : config.tradeDirection) === dir;
                  return (
                    <button
                      key={dir}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setConfig((c) => ({ ...c, tradeDirection: dir }))
                      }
                      className={`seg-item flex-1 ${active ? "is-active" : ""}`}
                    >
                      {dir === "LONG" ? "Long" : "Short"}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Indicators */}
            <section className="panel p-5">
              <IndicatorSelector
                indicators={config.indicators}
                onChange={(indicators) =>
                  setConfig((c) => ({ ...c, indicators }))
                }
              />
            </section>

            {/* Entry Conditions */}
            <section className="panel p-5">
              <ConditionBuilder
                label="Entry Conditions (Buy Signal)"
                group={config.entryConditions}
                indicators={config.indicators}
                onChange={(entryConditions) =>
                  setConfig((c) => ({ ...c, entryConditions }))
                }
              />
            </section>

            {/* Exit Conditions */}
            <section className="panel p-5">
              <ConditionBuilder
                label="Exit Conditions (Sell Signal)"
                group={config.exitConditions}
                indicators={config.indicators}
                onChange={(exitConditions) =>
                  setConfig((c) => ({ ...c, exitConditions }))
                }
              />
            </section>

            {/* Position Sizing & Risk Management */}
            <section className="panel p-5">
              <PositionSizingPanel
                currencySymbol={currencySymbolFor(symbol)}
                positionSizing={config.positionSizing}
                stopLoss={config.stopLoss}
                takeProfit={config.takeProfit}
                onPositionSizingChange={(positionSizing) =>
                  setConfig((c) => ({ ...c, positionSizing }))
                }
                onStopLossChange={(stopLoss) =>
                  setConfig((c) => ({ ...c, stopLoss }))
                }
                onTakeProfitChange={(takeProfit) =>
                  setConfig((c) => ({ ...c, takeProfit }))
                }
              />
            </section>

            {/* Advanced */}
            <section className="panel p-5 flex flex-col gap-3">
              <h3 className="panel-title">
                Advanced Settings
              </h3>
              <div className="flex flex-wrap gap-x-6 gap-y-3">
                <label className="flex items-center gap-2">
                  <span className="text-xs text-ink-2">
                    Cooldown (bars):
                  </span>
                  <input
                    type="number"
                    value={config.cooldownBars || 0}
                    onChange={(e) =>
                      setConfig((c) => ({
                        ...c,
                        cooldownBars: parseInt(e.target.value) || 0,
                      }))
                    }
                    className={compactField}
                  />
                </label>
                <label className="flex items-center gap-2">
                  <span className="text-xs text-ink-2">
                    Commission (% a fill):
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.01}
                    value={(config.costs ?? DEFAULT_COSTS).commissionPercent}
                    onChange={(e) =>
                      setConfig((c) => ({
                        ...c,
                        costs: {
                          ...(c.costs ?? DEFAULT_COSTS),
                          commissionPercent: Math.min(5, Math.max(0, parseFloat(e.target.value) || 0)),
                        },
                      }))
                    }
                    className={compactField}
                  />
                </label>
                <label className="flex items-center gap-2">
                  <span className="text-xs text-ink-2">
                    Slippage (%):
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.01}
                    value={(config.costs ?? DEFAULT_COSTS).slippagePercent}
                    onChange={(e) =>
                      setConfig((c) => ({
                        ...c,
                        costs: {
                          ...(c.costs ?? DEFAULT_COSTS),
                          slippagePercent: Math.min(5, Math.max(0, parseFloat(e.target.value) || 0)),
                        },
                      }))
                    }
                    className={compactField}
                  />
                </label>
              </div>
              <p className="text-xs text-muted">
                Signals fill at the next day&apos;s open. Every fill pays the commission; entries, signal exits
                and stops also pay the slippage.
              </p>
            </section>
          </div>

          {/* Right: Summary & Backtest Config */}
          <div className="w-full xl:w-[360px] space-y-5 shrink-0 xl:overflow-auto">
            <StrategySummary config={config} />

            {/* Backtest Configuration */}
            <section className="panel p-5 flex flex-col gap-4">
              <h3 className="panel-title">
                Backtest configuration
              </h3>

              <div className="flex flex-col gap-3">
                <div>
                  <label htmlFor="bt-symbol" className="field-label">
                    Symbol
                  </label>
                  <div className="relative">
                    <Search
                      size={14}
                      aria-hidden="true"
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                    />
                    <input
                      id="bt-symbol"
                      value={symbol}
                      onChange={(e) =>
                        setSymbol(e.target.value.toUpperCase())
                      }
                      className="field pl-9 tabular-nums"
                      placeholder="AAPL, TSLA, BTC-USD…"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <label htmlFor="bt-start-date" className="field-label">
                      Start Date
                    </label>
                    <input
                      id="bt-start-date"
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="field px-2 text-xs tabular-nums"
                    />
                  </div>
                  <div className="min-w-0">
                    <label htmlFor="bt-end-date" className="field-label">
                      End Date
                    </label>
                    <input
                      id="bt-end-date"
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="field px-2 text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="bt-initial-capital" className="field-label">
                    Initial Capital
                  </label>
                  <div className="relative">
                    {/* The backtest runs in the stock's currency: rupees for an NSE symbol. */}
                    <span
                      aria-hidden="true"
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted pointer-events-none"
                    >
                      {currencySymbolFor(symbol)}
                    </span>
                    <input
                      id="bt-initial-capital"
                      type="number"
                      value={initialCapital}
                      onChange={(e) =>
                        setInitialCapital(parseInt(e.target.value) || 100000)
                      }
                      className="field pl-9 tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleRunBacktest}
                disabled={running || config.indicators.length === 0}
                className="btn btn-secondary btn-block"
              >
                {running ? (
                  <>
                    <Loader2 size={16} aria-hidden="true" className="animate-spin" />
                    Running backtest…
                  </>
                ) : (
                  <>
                    <Play size={16} aria-hidden="true" />
                    Run Backtest
                  </>
                )}
              </button>
            </section>

            {/* Quick Tips */}
            <section className="panel p-5 flex flex-col gap-2">
              <h3 className="panel-title">
                Tips
              </h3>
              <ul className="space-y-1.5 text-xs text-muted">
                <li>Add indicators first, then reference them in conditions</li>
                <li>Use “crosses above/below” for crossover strategies</li>
                <li>Set stop-loss to protect against large drawdowns</li>
                <li>Start simple and add complexity gradually</li>
                <li>Test across different time periods to check robustness</li>
              </ul>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
