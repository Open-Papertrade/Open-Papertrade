"use client";

import { Plus, X, Info } from "lucide-react";
import { useCallback, useState } from "react";
import type { IndicatorConfig, IndicatorType } from "@/types/backtesting";
import { INDICATOR_DEFAULTS } from "@/types/backtesting";

interface Props {
  indicators: IndicatorConfig[];
  onChange: (indicators: IndicatorConfig[]) => void;
}

const INDICATOR_TYPES: IndicatorType[] = [
  "RSI", "SMA", "EMA", "MACD", "BOLLINGER", "ATR", "STOCHASTIC", "VWAP", "OBV",
];

export default function IndicatorSelector({ indicators, onChange }: Props) {
  const [showAdd, setShowAdd] = useState(false);

  // Only ever called on click. As a plain function referenced from the .map() below, the React
  // Compiler treats it as render code and flags Date.now(); useCallback marks it as a callback.
  const addIndicator = useCallback((type: IndicatorType) => {
    const defaults = INDICATOR_DEFAULTS[type];
    const newInd: IndicatorConfig = {
      id: `${type.toLowerCase()}_${Date.now()}`,
      type,
      params: { ...defaults.params },
      source: defaults.source,
    };
    onChange([...indicators, newInd]);
    setShowAdd(false);
  }, [indicators, onChange]);

  const removeIndicator = (id: string) => {
    onChange(indicators.filter((i) => i.id !== id));
  };

  const updateParam = (id: string, key: string, value: number) => {
    onChange(
      indicators.map((i) =>
        i.id === id ? { ...i, params: { ...i.params, [key]: value } } : i
      )
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="panel-title">
          Technical Indicators
        </h3>
        <button
          type="button"
          onClick={() => setShowAdd(!showAdd)}
          aria-expanded={showAdd}
          className="btn btn-secondary btn-sm"
        >
          <Plus size={14} aria-hidden="true" /> Add
        </button>
      </div>

      {showAdd && (
        <div className="well grid grid-cols-2 sm:grid-cols-3 gap-1 p-1.5">
          {INDICATOR_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => addIndicator(type)}
              className="flex flex-col items-start gap-0.5 rounded-sm px-3 py-2 text-left hover:bg-paper-3 transition-colors"
            >
              <span className="text-sm font-semibold text-ink">{type}</span>
              <span className="text-xs text-muted">
                {INDICATOR_DEFAULTS[type].description.split("—")[0].trim()}
              </span>
            </button>
          ))}
        </div>
      )}

      {indicators.length === 0 && !showAdd && (
        <p className="well empty py-6">
          No indicators added yet. Click “Add” to get started.
        </p>
      )}

      <div className="flex flex-col gap-2">
        {indicators.map((ind) => {
          // The description reads "Name — what it measures"; the tooltip sets the two parts on their own lines.
          const [indName, indAbout] = INDICATOR_DEFAULTS[ind.type].description
            .split("—")
            .map((part) => part.trim());
          return (
            <div
              key={ind.id}
              className="well flex items-start gap-3 p-3 group"
            >
              <div className="flex-1 min-w-0 flex flex-col gap-2">
                <div className="flex items-center gap-1">
                  <span className="text-sm font-semibold text-ink">
                    {ind.type}
                  </span>
                  <div className="group/tip relative">
                    <button
                      type="button"
                      aria-label={`About ${ind.type}`}
                      aria-describedby={`${ind.id}-about`}
                      className="btn btn-ghost btn-icon text-muted"
                    >
                      <Info size={14} aria-hidden="true" />
                    </button>
                    <div
                      id={`${ind.id}-about`}
                      role="tooltip"
                      className="popover absolute left-0 bottom-full mb-1 w-56 p-2.5 text-xs hidden group-hover/tip:block group-focus-within/tip:block z-10"
                    >
                      <span className="block font-semibold text-ink">{indName}</span>
                      {indAbout && (
                        <span className="block mt-0.5 text-ink-2">
                          {indAbout.charAt(0).toUpperCase() + indAbout.slice(1)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {Object.entries(ind.params).map(([key, val]) => (
                    <label key={key} className="flex items-center gap-1.5">
                      <span className="text-xs text-muted capitalize">
                        {key}:
                      </span>
                      <input
                        type="number"
                        value={val}
                        onChange={(e) =>
                          updateParam(ind.id, key, parseInt(e.target.value) || 0)
                        }
                        className="field w-16 h-8 min-h-8 px-2 text-xs tabular-nums"
                      />
                    </label>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => removeIndicator(ind.id)}
                aria-label={`Remove ${ind.type}`}
                title="Remove indicator"
                className="btn btn-ghost btn-icon shrink-0 hover:text-error opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
