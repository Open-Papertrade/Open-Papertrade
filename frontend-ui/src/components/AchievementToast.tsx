"use client";

import React, {
  createContext, useContext, useState, useCallback, useEffect, useRef, ReactNode,
} from "react";
import { Trophy, X } from "lucide-react";

interface AchievementData {
  id: string;
  name: string;
  description: string;
  icon: string;
}

interface AchievementToastContextType {
  showAchievements: (achievements: AchievementData[]) => void;
}

const AchievementToastContext = createContext<AchievementToastContextType | undefined>(undefined);

export function useAchievementToast() {
  const context = useContext(AchievementToastContext);
  if (!context) {
    throw new Error("useAchievementToast must be used within AchievementToastProvider");
  }
  return context;
}

const AUTO_DISMISS_MS = 5000;
const ENTER_MS = 300;
const EXIT_MS = 250;

type ToastPhase = "enter" | "visible" | "exit";
interface ActiveToast extends AchievementData {
  key: number;
  phase: ToastPhase;
  startedAt: number;
  paused: boolean;
  remaining: number;
}

let toastKeyCounter = 0;

// Inject shared keyframes once. Transform and opacity only: a short slide and fade, and the countdown bar.
function ensureStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById("op-toast-styles")) return;
  const el = document.createElement("style");
  el.id = "op-toast-styles";
  el.textContent = `
    @keyframes op-toast-in {
      from { transform: translateX(16px); opacity: 0; }
      to   { transform: translateX(0); opacity: 1; }
    }
    @keyframes op-toast-out {
      from { transform: translateX(0); opacity: 1; }
      to   { transform: translateX(16px); opacity: 0; }
    }
    @keyframes op-toast-progress {
      from { transform: scaleX(1); }
      to   { transform: scaleX(0); }
    }
  `;
  document.head.appendChild(el);
}

export function AchievementToastProvider({ children }: { children: ReactNode }) {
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

  const scheduleDismiss = useCallback((key: number, ms: number) => {
    const timer = timers.current[key];
    if (timer) clearTimeout(timer);
    timers.current[key] = setTimeout(() => dismiss(key), ms);
  }, [dismiss]);

  const showAchievements = useCallback((achievements: AchievementData[]) => {
    if (achievements.length === 0) return;
    const newToasts: ActiveToast[] = achievements.map((a) => ({
      ...a,
      key: ++toastKeyCounter,
      phase: "enter",
      startedAt: Date.now(),
      paused: false,
      remaining: AUTO_DISMISS_MS,
    }));
    setToasts(prev => [...prev, ...newToasts]);
    newToasts.forEach((t) => {
      // Promote to visible after the enter animation
      setTimeout(() => {
        setToasts(prev => prev.map(p => p.key === t.key ? { ...p, phase: "visible" } : p));
      }, ENTER_MS);
      scheduleDismiss(t.key, AUTO_DISMISS_MS + ENTER_MS);
    });
  }, [scheduleDismiss]);

  const handleMouseEnter = useCallback((key: number) => {
    const timer = timers.current[key];
    if (timer) clearTimeout(timer);
    delete timers.current[key];
    setToasts(prev => prev.map(t => {
      if (t.key !== key) return t;
      const elapsed = Date.now() - t.startedAt;
      return { ...t, paused: true, remaining: Math.max(0, AUTO_DISMISS_MS - elapsed) };
    }));
  }, []);

  const handleMouseLeave = useCallback((key: number) => {
    setToasts(prev => prev.map(t => {
      if (t.key !== key) return t;
      const remaining = t.remaining;
      timers.current[key] = setTimeout(() => dismiss(key), remaining);
      return { ...t, paused: false, startedAt: Date.now() - (AUTO_DISMISS_MS - remaining) };
    }));
  }, [dismiss]);

  return (
    <AchievementToastContext.Provider value={{ showAchievements }}>
      {children}
      <div
        aria-live="polite"
        style={{
          position: "fixed",
          top: 24,
          right: 24,
          zIndex: 9999,
          display: "flex",
          flexDirection: "column",
          gap: 12,
          pointerEvents: "none",
          maxWidth: 380,
        }}
      >
        {toasts.map((t) => (
          <div
            key={t.key}
            onMouseEnter={() => handleMouseEnter(t.key)}
            onMouseLeave={() => handleMouseLeave(t.key)}
            style={{
              pointerEvents: "auto",
              animation:
                t.phase === "enter"  ? `op-toast-in ${ENTER_MS}ms var(--ease-out) forwards` :
                t.phase === "exit"   ? `op-toast-out ${EXIT_MS}ms var(--ease-in) forwards` :
                                       undefined,
              width: "min(360px, calc(100vw - 48px))",
            }}
          >
            <div className="popover relative flex items-start gap-3 py-3 pl-3.5 pr-2 overflow-hidden">
              {/* Type: a small trophy in the up colour; the words sit beside it */}
              <span className="flex h-5 shrink-0 items-center text-up">
                <Trophy size={16} aria-hidden="true" />
              </span>

              {/* Text */}
              <div className="flex-1 min-w-0">
                <p className="text-xs leading-5 text-muted">
                  Achievement unlocked
                </p>
                <p className="text-sm font-semibold leading-snug text-ink">
                  {t.name}
                </p>
                <p className="mt-0.5 text-xs text-ink-2">
                  {t.description}
                </p>
              </div>

              {/* Close button */}
              <button
                type="button"
                onClick={() => dismiss(t.key)}
                aria-label="Dismiss achievement notification"
                className="btn btn-ghost btn-icon -my-1.5 shrink-0 text-muted hover:text-ink focus-visible:text-ink"
              >
                <X size={14} aria-hidden="true" />
              </button>

              {/* Progress bar */}
              <div aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden">
                <div
                  className="h-full bg-rule-2 origin-left"
                  style={{
                    animationName: t.phase === "visible" ? "op-toast-progress" : "none",
                    animationDuration: `${t.remaining}ms`,
                    animationTimingFunction: "linear",
                    animationFillMode: "forwards",
                    animationPlayState: t.paused ? "paused" : "running",
                  }}
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </AchievementToastContext.Provider>
  );
}
