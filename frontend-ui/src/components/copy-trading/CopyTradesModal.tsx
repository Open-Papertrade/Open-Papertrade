"use client";

import { useEffect, useState } from "react";
import {
  X, Copy, Loader2, AlertTriangle, TrendingUp, Clock, Percent, Shuffle,
} from "lucide-react";
import { userAPI, type PublicProfile } from "@/lib/api";
import { usePortfolio } from "@/context/PortfolioContext";
import { useToast } from "@/components/Toast";
import { formatCurrency, formatWinRate, getCurrentCurrency } from "@/lib/utils";

interface Props {
  open: boolean;
  onClose: () => void;
  trader: PublicProfile;
  onSuccess: () => void;
}

const DELAY_OPTIONS: { value: string; label: string; hint: string }[] = [
  { value: "NONE", label: "Instant",   hint: "Fire the moment the leader trades" },
  { value: "1H",   label: "1 hour",    hint: "Give yourself a buffer" },
  { value: "6H",   label: "6 hours",   hint: "Half-day delay" },
  { value: "24H",  label: "24 hours",  hint: "Full day for review" },
];

const PRESETS = [1000, 5000, 10000, 25000];

export default function CopyTradesModal({ open, onClose, trader, onSuccess }: Props) {
  const { user } = usePortfolio();
  const toast = useToast();

  const buyingPower = Number(user?.buyingPower ?? 0);
  const defaultAllocation = Math.min(5000, Math.floor(buyingPower * 0.1) || 5000);
  // Store as string so the user can freely clear the field and type a new number.
  // Numeric value is derived below.
  const [allocatedText, setAllocatedText] = useState<string>(String(defaultAllocation));
  const allocated = Number(allocatedText.replace(/,/g, "")) || 0;
  const setAllocated = (n: number) => setAllocatedText(String(n));

  const [delay, setDelay] = useState("NONE");
  const [proportional, setProportional] = useState(true);
  const [maxPct, setMaxPct] = useState(25);
  const [copySells, setCopySells] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Lock body scroll while open
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const invalid = allocated <= 0 || allocated > buyingPower;
  const remainingAfter = Math.max(0, buyingPower - allocated);
  const pctOfBuyingPower = buyingPower > 0 ? (allocated / buyingPower) * 100 : 0;

  const submit = async () => {
    if (invalid || submitting) return;
    setSubmitting(true);
    try {
      await userAPI.startCopyTrading(trader.username, {
        allocatedFunds: allocated,
        tradeDelay: delay,
        proportionalSizing: proportional,
        maxTradePercent: maxPct,
        copySells,
      });
      toast.success(
        `Now copying @${trader.username}`,
        `${formatCurrency(allocated)} allocated, trade delay ${delay === "NONE" ? "instant" : delay.toLowerCase()}`,
      );
      onSuccess();
      onClose();
    } catch (e) {
      toast.error("Couldn't start copy trading", (e instanceof Error && e.message) || "Please try again.");
    }
    setSubmitting(false);
  };

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="copy-title"
    >
      {/* Backdrop. It fills the viewport, so its focus ring is drawn inside the edge. */}
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 scrim focus-visible:-outline-offset-2"
        style={{ animation: "op-toast-in-fade var(--dur-short) var(--ease-out)" }}
      />

      {/* Card */}
      <div
        className="dialog relative w-full max-w-md max-h-full overflow-y-auto"
        style={{ animation: "op-modal-pop var(--dur-short) var(--ease-out)" }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="btn btn-ghost btn-icon absolute top-4 right-4 z-10"
        >
          <X size={16} aria-hidden="true" />
        </button>

        <div className="p-6">
          {/* Header */}
          <h2 id="copy-title" className="pr-10 text-xl font-semibold text-ink">
            Mirror @{trader.username}
          </h2>
          <p className="mt-1 text-sm text-ink-2 leading-relaxed">
            Every trade they make fires an automatic mirror in your account.
            You can pause or adjust anytime.
          </p>

          {/* Leader stats snapshot */}
          <div className="mt-5 well grid grid-cols-3 divide-x divide-rule">
            <StatMini label="Return" value={`${trader.portfolioReturn >= 0 ? "+" : ""}${trader.portfolioReturn}%`}
                      accent={trader.portfolioReturn >= 0 ? "green" : "red"} />
            <StatMini label="Win rate" value={formatWinRate(trader.winRate, "—")} />
            <StatMini label="Trades" value={String(trader.totalTrades)} />
          </div>

          <div className="my-6 h-px bg-rule" />

          {/* Allocation */}
          <div>
            <div className="flex items-baseline justify-between gap-3 mb-1">
              <label htmlFor="copy-allocation" className="field-label mb-0">
                Allocated funds
              </label>
              <span className="text-xs tabular-nums text-muted">
                Available: {formatCurrency(buyingPower)}
              </span>
            </div>
            <div className="relative">
              <span aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 tabular-nums text-muted text-sm">{getCurrentCurrency().symbol}</span>
              <input
                id="copy-allocation"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={allocatedText}
                onChange={(e) => {
                  // Only accept digits — allow empty, disallow leading zeros unless the whole value is "0"
                  const raw = e.target.value.replace(/[^0-9]/g, "");
                  const cleaned = raw.length > 1 ? raw.replace(/^0+/, "") : raw;
                  setAllocatedText(cleaned);
                }}
                onBlur={() => {
                  // If left empty, snap back to "0" on blur so downstream math stays safe.
                  if (allocatedText === "") setAllocatedText("0");
                }}
                placeholder="0"
                aria-invalid={allocated > buyingPower}
                className="field pl-7 tabular-nums text-lg font-semibold"
              />
            </div>
            {/* Preset chips */}
            <div className="seg mt-2" role="group" aria-label="Preset amounts">
              {PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setAllocated(Math.min(p, buyingPower))}
                  disabled={p > buyingPower}
                  aria-pressed={allocated === p}
                  className={`seg-item tabular-nums disabled:opacity-40 ${allocated === p ? "is-active" : ""}`}
                >
                  {formatCurrency(p)}
                </button>
              ))}
            </div>
            {buyingPower > 0 && (
              <div className="mt-3 h-1 bg-paper-3 rounded-full overflow-hidden" aria-hidden="true">
                <div
                  className="h-full bg-accent"
                  style={{ width: `${Math.min(100, pctOfBuyingPower)}%` }}
                />
              </div>
            )}
            <div className="mt-1.5 text-xs tabular-nums text-muted flex flex-wrap items-center justify-between gap-x-3">
              <span>{pctOfBuyingPower.toFixed(1)}% of your buying power</span>
              <span>Remaining: {formatCurrency(remainingAfter)}</span>
            </div>
          </div>

          {/* Trade delay */}
          <div className="mt-6">
            <span id="copy-delay-label" className="field-label flex items-center gap-1">
              <Clock size={11} aria-hidden="true" />
              Trade delay
            </span>
            <div className="seg grid grid-cols-4 w-full" role="group" aria-labelledby="copy-delay-label">
              {DELAY_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => setDelay(o.value)}
                  title={o.hint}
                  aria-pressed={delay === o.value}
                  className={`seg-item ${delay === o.value ? "is-active" : ""}`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Advanced toggles */}
          <div className="mt-6 space-y-3">
            <ToggleRow
              icon={<Shuffle size={14} aria-hidden="true" />}
              title="Proportional sizing"
              description="Match the leader's portfolio-% per trade"
              checked={proportional}
              onChange={setProportional}
            />
            <ToggleRow
              icon={<TrendingUp size={14} aria-hidden="true" />}
              title="Copy sells"
              description="Also mirror when the leader exits positions"
              checked={copySells}
              onChange={setCopySells}
            />
          </div>

          {/* Max trade % slider */}
          <div className="mt-5">
            <div className="flex items-center justify-between gap-3 mb-2">
              <label htmlFor="copy-max-pct" className="field-label mb-0 flex items-center gap-1.5">
                <Percent size={11} aria-hidden="true" />
                Max per-trade cap
              </label>
              <span className="tabular-nums text-sm font-semibold text-ink">
                {maxPct}%
              </span>
            </div>
            <input
              id="copy-max-pct"
              type="range"
              min={5}
              max={100}
              step={5}
              value={maxPct}
              onChange={(e) => setMaxPct(Number(e.target.value))}
              className="w-full accent-accent"
            />
            <div className="mt-1 text-xs tabular-nums text-muted">
              No single mirror can use more than {formatCurrency(allocated * maxPct / 100)} of your allocation.
            </div>
          </div>

          {/* Warning if invalid */}
          {invalid && allocated > buyingPower && (
            <div className="notice notice-error mt-5" role="alert">
              <AlertTriangle size={14} aria-hidden="true" className="shrink-0 mt-0.5 text-error" />
              <div className="tabular-nums">You only have {formatCurrency(buyingPower)} available. Lower the allocation.</div>
            </div>
          )}

          {/* Actions */}
          <div className="mt-6 flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn btn-secondary flex-1"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={invalid || submitting || allocated <= 0}
              className="btn btn-primary flex-1"
            >
              {submitting ? (
                <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
              ) : (
                <>
                  <Copy size={14} aria-hidden="true" />
                  Start copying
                </>
              )}
            </button>
          </div>

          <p className="mt-3 text-center text-xs text-muted">
            All trades are simulated. You can stop copying at any time.
          </p>
        </div>
      </div>

      <style jsx>{`
        @keyframes op-toast-in-fade {
          from { opacity: 0; }
          to   { opacity: 1; }
        }
        @keyframes op-modal-pop {
          from { transform: translateY(6px); opacity: 0; }
          to   { transform: none; opacity: 1; }
        }
      `}</style>
    </div>
  );
}

/* ── helpers ─────────────────────────────────────────────────── */

function StatMini({
  label, value, accent,
}: {
  label: string;
  value: string;
  accent?: "green" | "red";
}) {
  const color =
    accent === "green" ? "text-up" :
    accent === "red"   ? "text-down" :
                         "text-ink";
  return (
    <div className="min-w-0 px-3 py-2.5">
      <div className="label mb-1">
        {label}
      </div>
      <div className={`tabular-nums text-sm font-semibold ${color}`}>{value}</div>
    </div>
  );
}

function ToggleRow({
  icon, title, description, checked, onChange,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="well w-full flex items-center gap-3 p-3 text-left transition-colors hover:border-rule-2"
    >
      <span className="shrink-0 text-muted">{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium text-ink">
          {title}
        </span>
        <span className="block text-xs text-muted leading-snug">
          {description}
        </span>
      </span>
      {/* The switch: the track changes colour, the knob slides (transform only). */}
      <span
        aria-hidden="true"
        className={`shrink-0 w-9 h-5 p-0.5 rounded-full transition-colors ${
          checked ? "bg-accent" : "bg-field"
        }`}
      >
        <span
          className={`block w-4 h-4 rounded-full bg-chalk transition-transform ${
            checked ? "translate-x-4" : "translate-x-0"
          }`}
        />
      </span>
    </button>
  );
}
