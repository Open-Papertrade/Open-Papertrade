"use client";

import { useEffect, useRef } from "react";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Rewind,
  FastForward,
  X,
  Keyboard,
} from "lucide-react";

interface ReplayControlsProps {
  totalBars: number;
  currentIndex: number;
  onIndexChange: (index: number) => void;
  isPlaying: boolean;
  onPlayPause: () => void;
  speed: number;
  onSpeedChange: (s: number) => void;
  onExit: () => void;
  currentTime?: string;
}

const SPEEDS = [0.5, 1, 2, 5, 10];

export default function ReplayControls({
  totalBars,
  currentIndex,
  onIndexChange,
  isPlaying,
  onPlayPause,
  speed,
  onSpeedChange,
  onExit,
  currentTime,
}: ReplayControlsProps) {
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isPlaying) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      return;
    }
    const intervalMs = 1000 / speed;
    timerRef.current = window.setInterval(() => {
      onIndexChange(Math.min(currentIndex + 1, totalBars - 1));
    }, intervalMs);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [isPlaying, speed, currentIndex, totalBars, onIndexChange]);

  useEffect(() => {
    if (isPlaying && currentIndex >= totalBars - 1) onPlayPause();
  }, [currentIndex, totalBars, isPlaying, onPlayPause]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === "Space") {
        e.preventDefault();
        onPlayPause();
      } else if (e.code === "ArrowRight") {
        onIndexChange(Math.min(currentIndex + 1, totalBars - 1));
      } else if (e.code === "ArrowLeft") {
        onIndexChange(Math.max(currentIndex - 1, 0));
      } else if (e.code === "Escape") {
        onExit();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [currentIndex, totalBars, onPlayPause, onIndexChange, onExit]);

  const progress = totalBars > 0 ? (currentIndex / (totalBars - 1)) * 100 : 0;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 bg-paper-2 border-t border-rule">
      {/* Mode badge: replay is a state, so it carries the accent */}
      <span className="tag tag-accent shrink-0">Replay</span>

      {/* Transport */}
      <div className="flex items-center gap-1 shrink-0">
        <TransportButton onClick={() => onIndexChange(0)} title="Jump to start">
          <Rewind size={14} aria-hidden="true" />
        </TransportButton>
        <TransportButton
          onClick={() => onIndexChange(Math.max(currentIndex - 1, 0))}
          title="Previous bar (←)"
          label="Previous bar"
        >
          <SkipBack size={14} aria-hidden="true" />
        </TransportButton>
        <button
          type="button"
          onClick={onPlayPause}
          title={isPlaying ? "Pause (Space)" : "Play (Space)"}
          aria-label={isPlaying ? "Pause" : "Play"}
          className="btn btn-secondary btn-icon"
        >
          {isPlaying ? (
            <Pause size={14} fill="currentColor" aria-hidden="true" />
          ) : (
            <Play size={14} fill="currentColor" aria-hidden="true" className="ml-0.5" />
          )}
        </button>
        <TransportButton
          onClick={() => onIndexChange(Math.min(currentIndex + 1, totalBars - 1))}
          title="Next bar (→)"
          label="Next bar"
        >
          <SkipForward size={14} aria-hidden="true" />
        </TransportButton>
        <TransportButton onClick={() => onIndexChange(totalBars - 1)} title="Jump to end">
          <FastForward size={14} aria-hidden="true" />
        </TransportButton>
      </div>

      {/* Scrubber + counter */}
      <div className="flex items-center gap-3 flex-1 min-w-40">
        <input
          type="range"
          min={0}
          max={totalBars - 1}
          value={currentIndex}
          onChange={(e) => onIndexChange(Number(e.target.value))}
          aria-label="Replay position"
          className="flex-1 min-w-0 h-1.5 appearance-none rounded-full cursor-pointer accent-accent"
          style={{
            background: `linear-gradient(to right, var(--color-accent) 0%, var(--color-accent) ${progress}%, var(--color-rule-2) ${progress}%, var(--color-rule-2) 100%)`,
          }}
        />
        <div className="flex items-baseline gap-1 tabular-nums shrink-0">
          <span className="text-xs font-semibold text-ink">
            {currentIndex + 1}
          </span>
          <span className="text-xs text-muted">/</span>
          <span className="text-xs text-muted">{totalBars}</span>
        </div>
      </div>

      {/* Current bar date */}
      {currentTime && (
        <div className="hidden md:flex items-baseline gap-1.5 shrink-0">
          <span className="label">Bar</span>
          <span className="tabular-nums text-xs text-ink">
            {formatBarTime(currentTime)}
          </span>
        </div>
      )}

      {/* Speed selector */}
      <div className="seg shrink-0" role="group" aria-label="Replay speed">
        {SPEEDS.map((s) => (
          <button
            type="button"
            key={s}
            onClick={() => onSpeedChange(s)}
            aria-pressed={speed === s}
            className={`seg-item tabular-nums ${speed === s ? "is-active" : ""}`}
          >
            {s}×
          </button>
        ))}
      </div>

      {/* Help + exit */}
      <div className="flex items-center gap-1 shrink-0">
        <span
          role="img"
          aria-label="Keyboard: Space plays or pauses, the arrow keys step, Esc exits"
          title="Space to play or pause, arrow keys to step, Esc to exit"
          className="hidden lg:flex p-1.5 text-muted cursor-help"
        >
          <Keyboard size={14} aria-hidden="true" />
        </span>
        <button
          type="button"
          onClick={onExit}
          title="Exit replay (Esc)"
          aria-label="Exit replay"
          className="btn btn-ghost btn-sm"
        >
          <X size={14} aria-hidden="true" />
          <span className="hidden sm:inline">Exit</span>
        </button>
      </div>
    </div>
  );
}

function TransportButton({
  onClick,
  title,
  label = title,
  children,
}: {
  onClick: () => void;
  title: string;
  /** The accessible name, when the tooltip carries a key hint the name should not. */
  label?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={label}
      className="btn btn-ghost btn-icon"
    >
      {children}
    </button>
  );
}

function formatBarTime(raw: string): string {
  // Intraday bars come through as pure-digit epoch strings
  if (/^\d+$/.test(raw)) {
    const d = new Date(Number(raw) * 1000);
    return d.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  // Daily bars come through as YYYY-MM-DD — shorten a bit
  const d = new Date(raw);
  if (!isNaN(d.getTime())) {
    return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
  }
  return raw;
}
