"use client";

import { useState } from "react";
import { X, Loader2, Zap } from "lucide-react";
import { API_HOST } from "@/lib/api";

interface Props {
  username: string;
  displayName: string;
  onClose: () => void;
  onSuccess: () => void;
  mode: "copy" | "mirror";
}

const DELAYS = [
  { value: "NONE", label: "Instant" },
  { value: "1H", label: "1 Hour" },
  { value: "6H", label: "6 Hours" },
  { value: "24H", label: "24 Hours" },
];

export default function CopySetupModal({ username, displayName, onClose, onSuccess, mode }: Props) {
  const [allocatedFunds, setAllocatedFunds] = useState(10000);
  const [tradeDelay, setTradeDelay] = useState("NONE");
  const [proportionalSizing, setProportionalSizing] = useState(true);
  const [maxTradePercent, setMaxTradePercent] = useState(25);
  const [copySells, setCopySells] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setLoading(true);
    setError(null);

    const endpoint = mode === "mirror"
      ? `${API_HOST}/api/users/copy-trading/mirror/${username}/`
      : `${API_HOST}/api/users/copy-trading/copy/${username}/`;

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          allocatedFunds,
          tradeDelay,
          proportionalSizing,
          maxTradePercent,
          copySells,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed");
      } else {
        onSuccess();
      }
    } catch {
      setError("Network error");
    }
    setLoading(false);
  };

  return (
    <div className="scrim fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="copy-setup-title"
        className="dialog w-full max-w-[440px] max-h-full overflow-y-auto p-6 flex flex-col gap-5"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="copy-setup-title" className="text-lg font-semibold text-ink">
              {mode === "mirror" ? "Mirror Portfolio" : "Start Copy Trading"}
            </h2>
            <p className="text-xs text-muted mt-0.5">
              {mode === "mirror" ? "Replicate" : "Auto-copy"} {displayName}&apos;s trades
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" title="Close" className="btn btn-ghost btn-icon -mr-2 -mt-1">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {/* Form */}
        <div className="flex flex-col gap-5">
          <div>
            <label htmlFor="copy-setup-funds" className="field-label">Allocate Funds ($)</label>
            <input
              id="copy-setup-funds"
              type="number"
              value={allocatedFunds}
              onChange={(e) => setAllocatedFunds(parseInt(e.target.value) || 0)}
              aria-describedby="copy-setup-funds-help"
              className="field tabular-nums"
            />
            <p id="copy-setup-funds-help" className="field-help">
              This amount is reserved from your buying power for copy trading.
            </p>
          </div>

          <div>
            <span id="copy-setup-delay" className="field-label">Trade Delay</span>
            <div className="seg w-full" role="group" aria-labelledby="copy-setup-delay">
              {DELAYS.map((d) => (
                <button
                  type="button"
                  key={d.value}
                  onClick={() => setTradeDelay(d.value)}
                  aria-pressed={tradeDelay === d.value}
                  className={`seg-item flex-1 tabular-nums ${tradeDelay === d.value ? "is-active" : ""}`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          {mode === "copy" && (
            <>
              <div>
                <label htmlFor="copy-setup-max" className="field-label tabular-nums">
                  Max per trade: {maxTradePercent}%
                </label>
                <input
                  id="copy-setup-max"
                  type="range"
                  min={5}
                  max={50}
                  value={maxTradePercent}
                  onChange={(e) => setMaxTradePercent(parseInt(e.target.value))}
                  className="w-full accent-accent"
                />
                <div className="flex justify-between text-xs text-muted tabular-nums">
                  <span>5% (safe)</span>
                  <span>50% (aggressive)</span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <span id="copy-setup-proportional" className="text-sm font-medium text-ink">Proportional Sizing</span>
                  <p className="text-xs text-muted">Scale trades relative to your allocated funds</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={proportionalSizing}
                  aria-labelledby="copy-setup-proportional"
                  onClick={() => setProportionalSizing(!proportionalSizing)}
                  className={`shrink-0 w-10 h-5 rounded-full transition-colors ${
                    proportionalSizing ? "bg-accent" : "bg-field"
                  }`}
                >
                  <span aria-hidden="true" className={`block w-4 h-4 rounded-full bg-chalk transition-transform mx-0.5 ${proportionalSizing ? "translate-x-5" : ""}`} />
                </button>
              </div>

              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <span id="copy-setup-sells" className="text-sm font-medium text-ink">Copy Sells</span>
                  <p className="text-xs text-muted">Auto-sell when the trader sells</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={copySells}
                  aria-labelledby="copy-setup-sells"
                  onClick={() => setCopySells(!copySells)}
                  className={`shrink-0 w-10 h-5 rounded-full transition-colors ${
                    copySells ? "bg-accent" : "bg-field"
                  }`}
                >
                  <span aria-hidden="true" className={`block w-4 h-4 rounded-full bg-chalk transition-transform mx-0.5 ${copySells ? "translate-x-5" : ""}`} />
                </button>
              </div>
            </>
          )}
        </div>

        {error && (
          <div role="alert" className="notice notice-error text-xs">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleSubmit}
          disabled={loading || allocatedFunds <= 0}
          className="btn btn-primary btn-block tabular-nums"
        >
          {loading ? (
            <Loader2 size={16} aria-hidden="true" className="animate-spin" />
          ) : (
            <Zap size={16} aria-hidden="true" />
          )}
          {mode === "mirror"
            ? `Mirror Portfolio ($${allocatedFunds.toLocaleString()})`
            : `Start Copying ($${allocatedFunds.toLocaleString()})`}
        </button>
      </div>
    </div>
  );
}
