"use client";

import { ArrowDown, ArrowUp } from "lucide-react";

interface MetricCardProps {
  label: string;
  value: string;
  change?: string;
  changeLabel?: string;
  subtext?: string;
  valueColor?: string;
  showLiveBadge?: boolean;
  isPositive?: boolean;
}

export default function MetricCard({
  label,
  value,
  change,
  changeLabel,
  subtext,
  valueColor = "var(--color-ink)",
  showLiveBadge = false,
  isPositive = true,
}: MetricCardProps) {
  const Arrow = isPositive ? ArrowUp : ArrowDown;
  return (
    <div className="stat">
      <div className="flex items-center justify-between gap-2">
        <span className="label">{label}</span>
        {showLiveBadge && <span className="tag tag-accent">Live</span>}
      </div>

      <span className="figure-lg" style={{ color: valueColor }}>
        {value}
      </span>

      {change ? (
        <div className={`flex items-center gap-1 text-xs font-medium ${isPositive ? "up" : "down"}`}>
          <Arrow size={13} aria-hidden="true" />
          <span className="tabular-nums">
            {change}
            {changeLabel && ` ${changeLabel}`}
          </span>
        </div>
      ) : subtext ? (
        <span className="text-xs text-muted">{subtext}</span>
      ) : null}
    </div>
  );
}
