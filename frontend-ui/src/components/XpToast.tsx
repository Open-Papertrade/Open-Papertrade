"use client";

import React, {
  createContext, useContext, useState, useCallback, useEffect, useRef, ReactNode,
} from "react";
import { Zap, TrendingUp, X } from "lucide-react";

interface XpToastData {
  amount: number;
  newLevel?: number;
  newRank?: string;
}

interface XpToastContextType {
  showXpGain: (amount: number, newLevel?: number, newRank?: string) => void;
}

const XpToastContext = createContext<XpToastContextType | undefined>(undefined);

export function useXpToast() {
  const context = useContext(XpToastContext);
  if (!context) {
    throw new Error("useXpToast must be used within XpToastProvider");
  }
  return context;
}

const AUTO_DISMISS_MS = 3500;
const AUTO_DISMISS_MS_RANK_UP = 5000;
const ENTER_MS = 320;
const EXIT_MS = 240;

type ToastPhase = "enter" | "visible" | "exit";
interface ActiveToast extends XpToastData {
  key: number;
  phase: ToastPhase;
  startedAt: number;
  paused: boolean;
  remaining: number;
}

let toastKeyCounter = 0;

// Transform and opacity only: a short slide and fade in and out, the figure and the rank line
// rising into place, and the countdown bar.
function ensureStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById("op-xp-styles")) return;
  const el = document.createElement("style");
  el.id = "op-xp-styles";
  el.textContent = `
    @keyframes op-xp-in {
      from { transform: translateX(16px); opacity: 0; }
      to   { transform: translateX(0); opacity: 1; }
    }
    @keyframes op-xp-out {
      from { transform: translateX(0); opacity: 1; }
      to   { transform: translateX(16px); opacity: 0; }
    }
    @keyframes op-xp-progress {
      from { transform: scaleX(1); }
      to   { transform: scaleX(0); }
    }
    @keyframes op-xp-count-up {
      0%   { transform: translateY(6px); opacity: 0; }
      100% { transform: translateY(0); opacity: 1; }
    }
    @keyframes op-xp-rankup-slide {
      0%   { transform: translateY(-4px); opacity: 0; }
      100% { transform: translateY(0); opacity: 1; }
    }
  `;
  document.head.appendChild(el);
}

export function XpToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ActiveToast[]>([]);
  const timers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  useEffect(() => { ensureStyles(); }, []);

  const dismiss = useCallback((key: number) => {
    setToasts(prev => prev.map(t => t.key === key ? { ...t, phase: "exit" } : t));
    const timer = timers.current[key];
    if (timer) clearTimeout(timer);
    delete timers.current[key];
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.key !== key));
    }, EXIT_MS);
  }, []);

  const showXpGain = useCallback((amount: number, newLevel?: number, newRank?: string) => {
    if (amount <= 0) return;
    const key = ++toastKeyCounter;
    const dismissMs = newRank ? AUTO_DISMISS_MS_RANK_UP : AUTO_DISMISS_MS;

    setToasts(prev => [...prev, {
      key,
      amount,
      newLevel,
      newRank,
      phase: "enter",
      startedAt: Date.now(),
      paused: false,
      remaining: dismissMs,
    }]);

    setTimeout(() => {
      setToasts(prev => prev.map(p => p.key === key ? { ...p, phase: "visible" } : p));
    }, ENTER_MS);
    timers.current[key] = setTimeout(() => dismiss(key), dismissMs + ENTER_MS);
  }, [dismiss]);

  const handleMouseEnter = useCallback((key: number) => {
    const timer = timers.current[key];
    if (timer) clearTimeout(timer);
    delete timers.current[key];
    setToasts(prev => prev.map(t => {
      if (t.key !== key) return t;
      const total = t.newRank ? AUTO_DISMISS_MS_RANK_UP : AUTO_DISMISS_MS;
      const elapsed = Date.now() - t.startedAt;
      return { ...t, paused: true, remaining: Math.max(0, total - elapsed) };
    }));
  }, []);

  const handleMouseLeave = useCallback((key: number) => {
    setToasts(prev => prev.map(t => {
      if (t.key !== key) return t;
      const total = t.newRank ? AUTO_DISMISS_MS_RANK_UP : AUTO_DISMISS_MS;
      timers.current[key] = setTimeout(() => dismiss(key), t.remaining);
      return { ...t, paused: false, startedAt: Date.now() - (total - t.remaining) };
    }));
  }, [dismiss]);

  return (
    <XpToastContext.Provider value={{ showXpGain }}>
      {children}
      <div
        aria-live="polite"
        style={{
          position: "fixed",
          bottom: 24,
          right: 24,
          zIndex: 9998,
          display: "flex",
          flexDirection: "column-reverse",  // newest at bottom, older stacks upward
          gap: 12,
          pointerEvents: "none",
          maxWidth: 340,
        }}
      >
        {toasts.map((t) => {
          const isRankUp = t.newRank != null;

          return (
            <div
              key={t.key}
              onMouseEnter={() => handleMouseEnter(t.key)}
              onMouseLeave={() => handleMouseLeave(t.key)}
              style={{
                pointerEvents: "auto",
                width: `min(${isRankUp ? 320 : 260}px, calc(100vw - 48px))`,
                animation:
                  t.phase === "enter" ? `op-xp-in ${ENTER_MS}ms var(--ease-out) forwards` :
                  t.phase === "exit"  ? `op-xp-out ${EXIT_MS}ms var(--ease-in) forwards` :
                                        undefined,
              }}
            >
              <div className="popover relative flex items-center gap-3 py-3 pl-3.5 pr-2 overflow-hidden">
                {/* Type: a small icon in the up colour; the words sit beside it */}
                <span className="flex shrink-0 text-up">
                  {isRankUp
                    ? <TrendingUp size={18} aria-hidden="true" />
                    : <Zap size={18} aria-hidden="true" />}
                </span>

                {/* Text */}
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-muted">
                    {isRankUp ? "Rank up" : "XP gained"}
                  </p>
                  <p
                    className="flex items-baseline gap-1.5"
                    style={{
                      animation: t.phase === "enter"
                        ? `op-xp-count-up 400ms var(--ease-out) 120ms both`
                        : undefined,
                    }}
                  >
                    <span className="figure text-xl leading-tight text-ink">
                      +{t.amount}
                    </span>
                    <span className="text-xs font-medium text-muted">
                      XP
                    </span>
                  </p>
                  {isRankUp && (
                    <p
                      className="mt-1 text-xs text-ink-2"
                      style={{ animation: "op-xp-rankup-slide 350ms var(--ease-out) 250ms both" }}
                    >
                      Now{" "}
                      <span className="font-semibold text-ink">
                        Lv.{t.newLevel} {t.newRank}
                      </span>
                    </p>
                  )}
                </div>

                {/* Close button */}
                <button
                  type="button"
                  onClick={() => dismiss(t.key)}
                  aria-label="Dismiss XP notification"
                  className="btn btn-ghost btn-icon self-start -my-1.5 shrink-0 text-muted focus-visible:text-ink"
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = "var(--color-paper-3)";
                    e.currentTarget.style.color = "var(--color-ink)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = "transparent";
                    e.currentTarget.style.color = "var(--color-muted)";
                  }}
                >
                  <X size={14} aria-hidden="true" />
                </button>

                {/* Progress bar */}
                <div aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden">
                  <div
                    className="h-full bg-rule-2 origin-left"
                    style={{
                      animationName: t.phase === "visible" ? "op-xp-progress" : "none",
                      animationDuration: `${t.remaining}ms`,
                      animationTimingFunction: "linear",
                      animationFillMode: "forwards",
                      animationPlayState: t.paused ? "paused" : "running",
                    }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </XpToastContext.Provider>
  );
}
