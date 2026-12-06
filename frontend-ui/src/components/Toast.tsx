"use client";

import React, {
  createContext, useContext, useState, useCallback, useEffect, useRef, ReactNode,
} from "react";
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X, type LucideIcon } from "lucide-react";

export type ToastVariant = "success" | "error" | "info" | "warning";

interface ToastOptions {
  variant?: ToastVariant;
  title: string;
  description?: string;
  duration?: number;   // ms; 0 = sticky (no auto-dismiss)
  icon?: ReactNode;    // override the default icon
}

interface ToastContextType {
  showToast: (opts: ToastOptions) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
  warning: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

const DEFAULT_DURATION = 4200;
const ENTER_MS = 300;
const EXIT_MS = 240;

type Phase = "enter" | "visible" | "exit";
interface ActiveToast extends Required<Omit<ToastOptions, "icon">> {
  key: number;
  phase: Phase;
  startedAt: number;
  paused: boolean;
  remaining: number;
  icon?: ReactNode;
}

let toastKeyCounter = 0;

// Variant → a state colour for the small icon, and the word screen readers hear before the title.
const VARIANT_META: Record<ToastVariant, { tone: string; label: string; icon: LucideIcon }> = {
  success: { tone: "text-success", label: "Success", icon: CheckCircle2 },
  error: { tone: "text-error", label: "Error", icon: AlertCircle },
  info: { tone: "text-ink-2", label: "Info", icon: Info },
  warning: { tone: "text-warn", label: "Warning", icon: AlertTriangle },
};

// Transform and opacity only: a short slide and fade in, the same out, and the countdown bar.
function ensureStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById("op-alert-styles")) return;
  const el = document.createElement("style");
  el.id = "op-alert-styles";
  el.textContent = `
    @keyframes op-alert-in {
      from { transform: translateX(-16px); opacity: 0; }
      to   { transform: translateX(0); opacity: 1; }
    }
    @keyframes op-alert-out {
      from { transform: translateX(0); opacity: 1; }
      to   { transform: translateX(-16px); opacity: 0; }
    }
    @keyframes op-alert-progress {
      from { transform: scaleX(1); }
      to   { transform: scaleX(0); }
    }
  `;
  document.head.appendChild(el);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ActiveToast[]>([]);
  const timers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  useEffect(() => { ensureStyles(); }, []);

  const dismiss = useCallback((key: number) => {
    setToasts(prev => prev.map(t => t.key === key ? { ...t, phase: "exit" } : t));
    const timer = timers.current[key];
    if (timer) clearTimeout(timer);
    delete timers.current[key];
    setTimeout(() => setToasts(prev => prev.filter(t => t.key !== key)), EXIT_MS);
  }, []);

  const showToast = useCallback((opts: ToastOptions) => {
    const key = ++toastKeyCounter;
    const duration = opts.duration ?? DEFAULT_DURATION;
    const toast: ActiveToast = {
      key,
      variant: opts.variant ?? "info",
      title: opts.title,
      description: opts.description ?? "",
      duration,
      icon: opts.icon,
      phase: "enter",
      startedAt: Date.now(),
      paused: false,
      remaining: duration,
    };
    setToasts(prev => [...prev, toast]);
    setTimeout(() => {
      setToasts(prev => prev.map(p => p.key === key ? { ...p, phase: "visible" } : p));
    }, ENTER_MS);
    if (duration > 0) {
      timers.current[key] = setTimeout(() => dismiss(key), duration + ENTER_MS);
    }
  }, [dismiss]);

  const success = useCallback((title: string, description?: string) => {
    showToast({ variant: "success", title, description });
  }, [showToast]);
  const error = useCallback((title: string, description?: string) => {
    showToast({ variant: "error", title, description, duration: 6000 });
  }, [showToast]);
  const info = useCallback((title: string, description?: string) => {
    showToast({ variant: "info", title, description });
  }, [showToast]);
  const warning = useCallback((title: string, description?: string) => {
    showToast({ variant: "warning", title, description });
  }, [showToast]);

  const handleMouseEnter = useCallback((key: number) => {
    const timer = timers.current[key];
    if (timer) clearTimeout(timer);
    delete timers.current[key];
    setToasts(prev => prev.map(t => {
      if (t.key !== key) return t;
      const elapsed = Date.now() - t.startedAt;
      return { ...t, paused: true, remaining: Math.max(0, t.duration - elapsed) };
    }));
  }, []);

  const handleMouseLeave = useCallback((key: number) => {
    setToasts(prev => prev.map(t => {
      if (t.key !== key) return t;
      if (t.duration === 0) return t;
      timers.current[key] = setTimeout(() => dismiss(key), t.remaining);
      return { ...t, paused: false, startedAt: Date.now() - (t.duration - t.remaining) };
    }));
  }, [dismiss]);

  return (
    <ToastContext.Provider value={{ showToast, success, error, info, warning }}>
      {children}
      <div
        aria-live="polite"
        style={{
          position: "fixed",
          bottom: 24,
          left: 24,
          zIndex: 9997,
          display: "flex",
          flexDirection: "column-reverse", // newest at bottom, older stacks upward
          gap: 12,
          pointerEvents: "none",
          maxWidth: 400,
        }}
      >
        {toasts.map((t) => {
          const meta = VARIANT_META[t.variant];
          const IconComp = meta.icon;
          return (
            <div
              key={t.key}
              onMouseEnter={() => handleMouseEnter(t.key)}
              onMouseLeave={() => handleMouseLeave(t.key)}
              style={{
                pointerEvents: "auto",
                width: "min(380px, calc(100vw - 48px))",
                animation:
                  t.phase === "enter" ? `op-alert-in ${ENTER_MS}ms var(--ease-out) forwards` :
                  t.phase === "exit"  ? `op-alert-out ${EXIT_MS}ms var(--ease-in) forwards` :
                                        undefined,
              }}
            >
              <div role="status" className="popover relative flex items-start gap-3 py-3 pl-3.5 pr-2 overflow-hidden">
                {/* Type: a small state-coloured icon; the word is read out before the title */}
                <span className={`flex h-5 shrink-0 items-center ${meta.tone}`}>
                  {t.icon ?? <IconComp size={16} aria-hidden="true" />}
                </span>

                {/* Text */}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold leading-5 text-ink">
                    <span className="sr-only">{meta.label}: </span>
                    {t.title}
                  </p>
                  {t.description && (
                    <p className="mt-0.5 text-xs text-ink-2">
                      {t.description}
                    </p>
                  )}
                </div>

                {/* Close button */}
                <button
                  type="button"
                  onClick={() => dismiss(t.key)}
                  aria-label="Dismiss notification"
                  className="btn btn-ghost btn-icon -my-1.5 shrink-0 text-muted hover:text-ink focus-visible:text-ink"
                >
                  <X size={14} aria-hidden="true" />
                </button>

                {/* Progress bar (only if auto-dismissing) */}
                {t.duration > 0 && (
                  <div aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden">
                    <div
                      className="h-full bg-rule-2 origin-left"
                      style={{
                        animationName: t.phase === "visible" ? "op-alert-progress" : "none",
                        animationDuration: `${t.remaining}ms`,
                        animationTimingFunction: "linear",
                        animationFillMode: "forwards",
                        animationPlayState: t.paused ? "paused" : "running",
                      }}
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
