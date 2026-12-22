"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, Loader2, RefreshCw, X } from "lucide-react";
import { userAPI, type ModelSignalState } from "@/lib/api";

/**
 * Buy and sell chances from the person's connected model, shown on a price chart.
 *
 * Sits in the top-left corner of the chart. The two figures are the model's
 * chance that the price is higher (buy) or lower (sell) after the chosen number
 * of trading days. Loading a chart never calls the model: that costs the
 * person's own tokens, so it happens only when they press Ask.
 */

const HORIZON_KEY = "op.signalHorizon";
const HINT_HIDDEN_KEY = "op.signalHintHidden";
const HORIZON_NAMES: Record<number, string> = { 1: "1 day", 5: "5 days", 20: "20 days" };
const DEFAULT_HORIZON = 5;

interface ModelSignalProps {
  symbol: string;
  /** Called when a side is picked. Without it the two sides link to the trade page. */
  onPick?: (side: "BUY" | "SELL") => void;
}

function storedHorizon(): number {
  if (typeof window === "undefined") return DEFAULT_HORIZON;
  const stored = Number(window.localStorage.getItem(HORIZON_KEY));
  return stored in HORIZON_NAMES ? stored : DEFAULT_HORIZON;
}

function ago(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

export default function ModelSignal({ symbol, onPick }: ModelSignalProps) {
  const [horizon, setHorizon] = useState(DEFAULT_HORIZON);
  const [state, setState] = useState<ModelSignalState | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [hintHidden, setHintHidden] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);
  const detailsId = useId();
  // Answers that arrive for a symbol or horizon the person has moved on from are dropped.
  const current = useRef("");

  useEffect(() => {
    setHorizon(storedHorizon());
    setHintHidden(window.localStorage.getItem(HINT_HIDDEN_KEY) === "1");
  }, []);

  useEffect(() => {
    const key = `${symbol}:${horizon}`;
    current.current = key;
    setState(null);
    setError(null);
    if (!symbol) return;
    userAPI
      .getModelSignal(symbol, horizon)
      .then((next) => {
        if (current.current === key) setState(next);
      })
      .catch(() => {
        // Not signed in, or the server is unreachable: the chart works without this.
      });
  }, [symbol, horizon]);

  // Close the details when clicking away or pressing Escape.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const ask = useCallback(
    async (refresh: boolean) => {
      const key = `${symbol}:${horizon}`;
      setAsking(true);
      setError(null);
      try {
        const next = await userAPI.askModelSignal(symbol, horizon, refresh);
        if (current.current === key) setState(next);
      } catch (problem) {
        if (current.current === key) {
          setError(problem instanceof Error ? problem.message : "The model could not be asked.");
          setOpen(true);
        }
      } finally {
        setAsking(false);
      }
    },
    [symbol, horizon],
  );

  const chooseHorizon = (days: number) => {
    setHorizon(days);
    window.localStorage.setItem(HORIZON_KEY, String(days));
  };

  if (!state) return null;

  // Nothing connected: one small pointer to where a model is connected, which can be dismissed for good.
  if (!state.connected) {
    if (hintHidden) return null;
    return (
      <div className="absolute top-2 left-2 z-10 flex items-center gap-1 rounded-control border border-rule bg-paper-2/95 pl-3 pr-1 py-1 text-xs text-ink-2">
        <Link href="/account#ai-model" className="underline underline-offset-2 hover:text-ink">
          Connect a model to see buy and sell chances
        </Link>
        <button
          type="button"
          onClick={() => {
            window.localStorage.setItem(HINT_HIDDEN_KEY, "1");
            setHintHidden(true);
          }}
          aria-label="Hide this"
          className="btn btn-ghost btn-icon btn-sm"
        >
          <X size={12} aria-hidden="true" />
        </button>
      </div>
    );
  }

  const signal = state.signal;
  const record = state.trackRecord;
  const horizonLabel =
    state.horizons.find((h) => h.days === horizon)?.label ?? `the next ${horizon} trading days`;
  // An answer whose days have passed has been checked against the real price. It is history, not a view.
  const past = Boolean(signal?.resolved);

  const sides = signal
    ? ([
        { side: "BUY", label: "Buy", chance: signal.buyChance, tone: "up" },
        { side: "SELL", label: "Sell", chance: signal.sellChance, tone: "down" },
      ] as const)
    : [];

  return (
    // The wrapper spans the chart so the details can use its full height, but lets clicks through to the chart.
    <div ref={rootRef} className="absolute inset-2 z-10 flex flex-col items-start gap-1 pointer-events-none">
      <div className="pointer-events-auto flex max-w-full items-center gap-1 rounded-control border border-rule bg-paper-2/95 p-1">
        {signal && !past ? (
          sides.map(({ side, label, chance, tone }) => {
            const leading = chance > 50;
            const className = `inline-flex items-baseline gap-1.5 rounded-control border px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-focus ${
              tone === "up"
                ? `border-up/45 text-up hover:bg-up/15 ${leading ? "bg-up/15" : ""}`
                : `border-down/45 text-down hover:bg-down/15 ${leading ? "bg-down/15" : ""}`
            }`;
            const title = `${label} ${symbol}: the model gives a ${chance}% chance the price is ${
              side === "BUY" ? "higher" : "lower"
            } after ${horizonLabel}`;
            const content = (
              <>
                <span>{label}</span>
                <span className="text-sm">{chance}%</span>
              </>
            );
            return onPick ? (
              <button key={side} type="button" onClick={() => onPick(side)} title={title} className={className}>
                {content}
              </button>
            ) : (
              <Link
                key={side}
                href={`/trade?symbol=${encodeURIComponent(symbol)}&side=${side.toLowerCase()}`}
                title={title}
                className={className}
              >
                {content}
              </Link>
            );
          })
        ) : (
          <button
            type="button"
            onClick={() => ask(past)}
            disabled={asking}
            className="btn btn-secondary btn-sm"
            title={`Ask ${state.model} for the chance ${symbol} is higher after ${horizonLabel}`}
          >
            {asking && <Loader2 size={12} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
            {asking ? "Asking your model" : past ? "Ask your model again" : "Ask your model: buy or sell?"}
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={detailsId}
          aria-label="About these chances"
          className="btn btn-ghost btn-icon btn-sm"
        >
          <ChevronDown
            size={14}
            aria-hidden="true"
            className={`transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          />
        </button>
      </div>

      {open && (
        <div
          id={detailsId}
          className="popover pointer-events-auto min-h-0 w-[min(320px,100%)] overflow-y-auto p-3 flex flex-col gap-3 text-xs"
        >
          <div>
            <span id={`${detailsId}-horizon`} className="field-label">
              Looking ahead
            </span>
            <div role="group" aria-labelledby={`${detailsId}-horizon`} className="seg w-full">
              {state.horizons.map(({ days }) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => chooseHorizon(days)}
                  aria-pressed={horizon === days}
                  className={`seg-item flex-1 tabular-nums focus-visible:z-10 ${horizon === days ? "is-active" : ""}`}
                >
                  {HORIZON_NAMES[days] ?? `${days} days`}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">{signal ? `Asked ${ago(signal.createdAt)}` : ""}</span>
            <button type="button" onClick={() => ask(Boolean(signal))} disabled={asking} className="btn btn-secondary btn-sm">
              {asking ? (
                <Loader2 size={12} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
              ) : (
                <RefreshCw size={12} aria-hidden="true" />
              )}
              {asking ? "Asking" : signal ? "Ask again" : "Ask now"}
            </button>
          </div>

          {error && (
            <p role="alert" className="notice notice-error text-ink-2">
              {error}
            </p>
          )}

          {signal ? (
            <>
              <div>
                <div
                  className="flex h-1.5 overflow-hidden rounded-full bg-down"
                  role="img"
                  aria-label={`Buy ${signal.buyChance}%, sell ${signal.sellChance}%`}
                >
                  <div className="bg-up" style={{ flexBasis: `${signal.buyChance}%` }} />
                </div>
                <p className="mt-2 text-ink-2 leading-relaxed">
                  {signal.model} gave a <span className="up font-semibold tabular-nums">{signal.buyChance}%</span>{" "}
                  chance that {symbol} closes above{" "}
                  <span className="tabular-nums">
                    {signal.price.toLocaleString(undefined, { maximumFractionDigits: 2 })} {signal.currency}
                  </span>{" "}
                  after {horizonLabel}, and a{" "}
                  <span className="down font-semibold tabular-nums">{signal.sellChance}%</span> chance that it closes
                  lower. Its confidence: {signal.confidence}.
                </p>
              </div>

              {past && (
                <p className="notice text-ink-2">
                  Those days have passed. {symbol} closed{" "}
                  {signal.wentUp ? "higher" : "lower or level"}
                  {signal.priceAfter !== null &&
                    `, at ${signal.priceAfter.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
                  {signal.calledIt === null ? "." : signal.calledIt ? ", as the model leaned." : ", against the model's lean."}
                </p>
              )}

              {signal.reasons.length > 0 && (
                <ul className="flex flex-col gap-1 list-disc pl-4 text-ink-2 leading-relaxed">
                  {signal.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              )}

              {signal.baseRate !== null && (
                <p className="text-muted leading-relaxed">
                  For comparison: over the past year {symbol} rose in{" "}
                  <span className="tabular-nums">{signal.baseRate}%</span> of stretches this long.
                </p>
              )}
            </>
          ) : (
            <p className="text-ink-2 leading-relaxed">
              Your model, {state.model}, is shown this chart&apos;s price history and recent headlines, and gives the
              chance that {symbol} is higher after {horizonLabel}. Asking uses your own key.
            </p>
          )}

          <p className="text-muted leading-relaxed">
            {record.checked > 0 ? (
              <>
                Checked against real prices, your model&apos;s answers leaned the right way{" "}
                <span className="tabular-nums text-ink-2">
                  {record.right} of {record.checked}
                </span>{" "}
                times.
              </>
            ) : (
              <>None of your model&apos;s answers has been checked against a real price yet.</>
            )}
            {record.waiting > 0 && <> {record.waiting} still waiting for their days to pass.</>}
          </p>

          <p className="text-muted leading-relaxed border-t border-rule pt-2">
            This is one model&apos;s estimate for practice trading. It is not advice, and it is often wrong.
          </p>
        </div>
      )}
    </div>
  );
}
