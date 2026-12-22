"use client";

import { AlertTriangle, Info, CheckCircle, AlertCircle } from "lucide-react";

export interface Pattern {
  id: string;
  name: string;
  icon: string;
  severity: string;
  description: string;
  advice: string;
  occurrences: number;
  total: number;
  frequency: number;
  examples: string[];
}

interface Props {
  pattern: Pattern;
}

export default function PatternCard({ pattern }: Props) {
  // Severity is a state, so it reads as a tag in the status colours (error, warn, success), never the
  // up/down figure colours; there is no .tag-error/.tag-success, so those two are composed from utilities.
  // The backend's emoji (`pattern.icon`) is not shown.
  const severityStyles: Record<string, { tag: string; icon: React.ReactNode }> = {
    danger: {
      tag: "bg-error/15 text-error",
      icon: <AlertCircle size={12} aria-hidden="true" />,
    },
    warning: {
      tag: "tag-warn",
      icon: <AlertTriangle size={12} aria-hidden="true" />,
    },
    info: {
      tag: "",
      icon: <Info size={12} aria-hidden="true" />,
    },
    positive: {
      tag: "bg-success/15 text-success",
      icon: <CheckCircle size={12} aria-hidden="true" />,
    },
  };

  const style = severityStyles[pattern.severity] || severityStyles.info;

  return (
    <div className="panel p-4 flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <h4 className="text-sm font-semibold text-ink">
          {pattern.name}
        </h4>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className={`tag ${style.tag} capitalize`}>
            {style.icon}
            {pattern.severity}
          </span>
          {pattern.frequency > 0 && (
            <span className="text-xs text-muted tabular-nums">
              {pattern.occurrences}/{pattern.total} trades ({pattern.frequency}%)
            </span>
          )}
        </div>
      </div>

      <p className="text-sm text-ink-2 leading-relaxed">
        {pattern.description}
      </p>

      {pattern.examples.length > 0 && (
        <ul className="flex flex-col gap-1">
          {pattern.examples.map((ex, i) => (
            <li
              key={i}
              className="text-xs tabular-nums text-muted bg-paper-3 px-2 py-1 rounded-sm"
            >
              {ex}
            </li>
          ))}
        </ul>
      )}

      <div className="pt-3 border-t border-rule">
        <p className="text-sm font-medium text-ink">
          {pattern.advice}
        </p>
      </div>
    </div>
  );
}
