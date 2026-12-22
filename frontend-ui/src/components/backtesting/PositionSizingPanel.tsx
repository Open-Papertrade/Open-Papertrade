"use client";

import { Info } from "lucide-react";
import type {
  PositionSizingConfig,
  PositionSizingMethod,
  StopLossConfig,
  TakeProfitConfig,
  StopLossType,
  TakeProfitType,
} from "@/types/backtesting";
import {
  POSITION_SIZING_LABELS,
  STOP_LOSS_LABELS,
  TAKE_PROFIT_LABELS,
} from "@/types/backtesting";

interface Props {
  positionSizing: PositionSizingConfig;
  stopLoss?: StopLossConfig;
  takeProfit?: TakeProfitConfig;
  onPositionSizingChange: (ps: PositionSizingConfig) => void;
  onStopLossChange: (sl: StopLossConfig | undefined) => void;
  onTakeProfitChange: (tp: TakeProfitConfig | undefined) => void;
  /** The currency sign of the stock being tested, for fixed amounts and prices. */
  currencySymbol?: string;
}

const PS_METHODS: PositionSizingMethod[] = [
  "FIXED_AMOUNT",
  "PERCENT_PORTFOLIO",
  "PERCENT_RISK",
  "KELLY_CRITERION",
];

const SL_TYPES: StopLossType[] = ["PERCENT", "ATR_MULTIPLE", "TRAILING_PERCENT", "FIXED_PRICE"];
const TP_TYPES: TakeProfitType[] = ["PERCENT", "RISK_REWARD_RATIO", "FIXED_PRICE"];

const PS_UNITS: Record<PositionSizingMethod, string> = {
  FIXED_AMOUNT: "$",
  PERCENT_PORTFOLIO: "%",
  PERCENT_RISK: "%",
  KELLY_CRITERION: "",
};

const PS_HINTS: Record<PositionSizingMethod, string> = {
  FIXED_AMOUNT: "Fixed dollar amount per trade",
  PERCENT_PORTFOLIO: "Percentage of total equity per trade",
  PERCENT_RISK: "% of equity you're willing to lose if stop-loss hits",
  KELLY_CRITERION: "Sizes from the win rate and payoff of earlier trades (10% until there are 5)",
};

// Compact fields that sit beside 32px controls.
const compactField = "field h-8 min-h-8 px-2 text-xs";

/** On/off switch: the knob slides with a transform; the word beside it repeats the state. */
function Switch({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onClick}
      className="inline-flex items-center gap-2 min-h-8 rounded-sm text-xs font-medium text-muted hover:text-ink transition-colors"
    >
      <span aria-hidden="true">{on ? "On" : "Off"}</span>
      <span
        aria-hidden="true"
        className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          on ? "bg-accent" : "bg-field"
        }`}
      >
        <span
          className={`h-4 w-4 rounded-full bg-chalk transition-transform ${
            on ? "translate-x-4.5" : "translate-x-0.5"
          }`}
        />
      </span>
    </button>
  );
}

export default function PositionSizingPanel({
  positionSizing,
  stopLoss,
  takeProfit,
  onPositionSizingChange,
  onStopLossChange,
  onTakeProfitChange,
  currencySymbol = "$",
}: Props) {
  return (
    <div className="flex flex-col gap-5">
      {/* Position Sizing */}
      <div className="flex flex-col gap-3">
        <h3 className="panel-title">
          Position Sizing
        </h3>
        <div className="seg grid grid-cols-1 sm:grid-cols-2 w-full">
          {PS_METHODS.map((method) => (
            <button
              key={method}
              type="button"
              aria-pressed={positionSizing.method === method}
              onClick={() =>
                onPositionSizingChange({
                  method,
                  value: method === "FIXED_AMOUNT" ? 10000 : method === "KELLY_CRITERION" ? 0 : 10,
                })
              }
              className={`seg-item justify-start text-left ${
                positionSizing.method === method ? "is-active" : ""
              }`}
            >
              {POSITION_SIZING_LABELS[method]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative group/tip">
            <button
              type="button"
              aria-label="About this sizing method"
              aria-describedby="bt-sizing-hint"
              className="btn btn-ghost btn-icon text-muted"
            >
              <Info size={14} aria-hidden="true" />
            </button>
            <div
              id="bt-sizing-hint"
              role="tooltip"
              className="popover absolute left-0 bottom-full mb-1 w-56 p-2.5 text-xs text-ink-2 hidden group-hover/tip:block group-focus-within/tip:block z-10"
            >
              {PS_HINTS[positionSizing.method]}
            </div>
          </div>
          {positionSizing.method !== "KELLY_CRITERION" && (
            <div className="flex items-center gap-1.5 flex-1">
              {PS_UNITS[positionSizing.method] === "$" && (
                <span className="text-xs text-muted">{currencySymbol}</span>
              )}
              <input
                type="number"
                value={positionSizing.value}
                onChange={(e) =>
                  onPositionSizingChange({
                    ...positionSizing,
                    value: parseFloat(e.target.value) || 0,
                  })
                }
                aria-label="Position size"
                className={`${compactField} w-24 tabular-nums`}
              />
              {PS_UNITS[positionSizing.method] === "%" && (
                <span className="text-xs text-muted">%</span>
              )}
            </div>
          )}
          {positionSizing.method === "KELLY_CRITERION" && (
            <span className="text-xs text-muted">
              Half-Kelly from the win rate and payoff of the trades so far, capped at 25% of cash.
              The first 5 trades use 10%. After a run of losses it can size to zero and stop trading.
            </span>
          )}
        </div>
      </div>

      {/* Stop Loss */}
      <div className="flex flex-col gap-3 pt-5 border-t border-rule">
        <div className="flex items-center justify-between gap-3">
          <h3 className="panel-title">
            Stop Loss
          </h3>
          <Switch
            on={!!stopLoss}
            label="Stop loss"
            onClick={() =>
              stopLoss
                ? onStopLossChange(undefined)
                : onStopLossChange({ type: "PERCENT", value: 5 })
            }
          />
        </div>

        {stopLoss && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={stopLoss.type}
              onChange={(e) =>
                onStopLossChange({
                  ...stopLoss,
                  type: e.target.value as StopLossType,
                })
              }
              aria-label="Stop loss type"
              className={`${compactField} w-auto`}
            >
              {SL_TYPES.map((t) => (
                <option key={t} value={t}>
                  {STOP_LOSS_LABELS[t]}
                </option>
              ))}
            </select>
            <input
              type="number"
              value={stopLoss.value}
              onChange={(e) =>
                onStopLossChange({
                  ...stopLoss,
                  value: parseFloat(e.target.value) || 0,
                })
              }
              aria-label="Stop loss value"
              className={`${compactField} w-20 tabular-nums`}
            />
            <span className="text-xs text-muted">
              {stopLoss.type === "PERCENT" || stopLoss.type === "TRAILING_PERCENT"
                ? "%"
                : stopLoss.type === "ATR_MULTIPLE"
                ? "x ATR"
                : currencySymbol}
            </span>
          </div>
        )}
      </div>

      {/* Take Profit */}
      <div className="flex flex-col gap-3 pt-5 border-t border-rule">
        <div className="flex items-center justify-between gap-3">
          <h3 className="panel-title">
            Take Profit
          </h3>
          <Switch
            on={!!takeProfit}
            label="Take profit"
            onClick={() =>
              takeProfit
                ? onTakeProfitChange(undefined)
                : onTakeProfitChange({ type: "PERCENT", value: 15 })
            }
          />
        </div>

        {takeProfit && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={takeProfit.type}
              onChange={(e) =>
                onTakeProfitChange({
                  ...takeProfit,
                  type: e.target.value as TakeProfitType,
                })
              }
              aria-label="Take profit type"
              className={`${compactField} w-auto`}
            >
              {TP_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TAKE_PROFIT_LABELS[t]}
                </option>
              ))}
            </select>
            <input
              type="number"
              value={takeProfit.value}
              onChange={(e) =>
                onTakeProfitChange({
                  ...takeProfit,
                  value: parseFloat(e.target.value) || 0,
                })
              }
              aria-label="Take profit value"
              className={`${compactField} w-20 tabular-nums`}
            />
            <span className="text-xs text-muted">
              {takeProfit.type === "PERCENT"
                ? "%"
                : takeProfit.type === "RISK_REWARD_RATIO"
                ? ": 1 R/R"
                : currencySymbol}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
