"use client";

import {
  Shield,
  Target,
  Brain,
  TrendingUp,
  GraduationCap,
  Sparkles,
} from "lucide-react";

export interface Tip {
  id: string;
  priority: number;
  title: string;
  body: string;
  category: string;
}

interface Props {
  tip: Tip;
}

// Category icons stay small and neutral; the priority tag carries the state.
const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  risk: <Shield size={14} aria-hidden="true" />,
  performance: <Target size={14} aria-hidden="true" />,
  behavior: <Brain size={14} aria-hidden="true" />,
  discipline: <Brain size={14} aria-hidden="true" />,
  timing: <Target size={14} aria-hidden="true" />,
  positive: <Sparkles size={14} aria-hidden="true" />,
  education: <GraduationCap size={14} aria-hidden="true" />,
  getting_started: <TrendingUp size={14} aria-hidden="true" />,
};

// Priority is a state: status colours (error, warn, success), composed from utilities where no .tag-* exists.
const PRIORITY_LABELS: Record<number, { text: string; tag: string }> = {
  1: { text: "Critical", tag: "bg-error/15 text-error" },
  2: { text: "Important", tag: "tag-warn" },
  3: { text: "Growth", tag: "" },
  4: { text: "Positive", tag: "" },
  5: { text: "Learn", tag: "" },
};

export default function TipCard({ tip }: Props) {
  const icon = CATEGORY_ICONS[tip.category] || CATEGORY_ICONS.education;
  const priority = PRIORITY_LABELS[tip.priority] || PRIORITY_LABELS[5];

  return (
    <div className="panel p-4 flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-muted shrink-0">{icon}</span>
          <h4 className="text-sm font-semibold text-ink">
            {tip.title}
          </h4>
        </div>
        <span className={`tag ${priority.tag} shrink-0`}>
          {priority.text}
        </span>
      </div>
      <p className="text-sm text-ink-2 leading-relaxed">
        {tip.body}
      </p>
    </div>
  );
}
