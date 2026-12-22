"use client";

import { formatCurrency } from "@/lib/utils";
import { Pause, Play, Square, Settings, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";

export interface RelData {
  id: string;
  leader: { username: string; name: string; avatarUrl: string | null; isDemo?: boolean };
  status: string;
  allocatedFunds: number;
  remainingFunds: number;
  tradeDelay: string;
  proportionalSizing: boolean;
  copySells: boolean;
  createdAt: string;
  stats?: {
    totalCopyTrades: number;
    executed: number;
    failed: number;
    pending: number;
    invested: number;
  };
}

interface Props {
  relationship: RelData;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onStop: (id: string) => void;
}

export default function CopyRelationshipCard({
  relationship: r,
  onPause,
  onResume,
  onStop,
}: Props) {
  const router = useRouter();
  const isActive = r.status === "ACTIVE";
  const isPaused = r.status === "PAUSED";
  const invested = r.stats?.invested ?? r.allocatedFunds - r.remainingFunds;

  return (
    <div className="panel p-5 flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div
          className="flex items-center gap-3 min-w-0 cursor-pointer rounded-md -m-1 p-1 hover:bg-paper-3 transition-colors"
          onClick={() => router.push(`/copy-trading/${r.leader.username}`)}
        >
          {r.leader.avatarUrl ? (
            <img src={r.leader.avatarUrl} alt="" className="w-10 h-10 shrink-0 rounded-full object-cover" />
          ) : (
            <span className="avatar w-10 h-10 text-sm" aria-hidden="true">
              {r.leader.name?.slice(0, 2).toUpperCase()}
            </span>
          )}
          <div className="min-w-0">
            <div className="text-sm font-semibold text-ink flex items-center gap-1.5">
              <span className="truncate">{r.leader.name}</span>
              {r.leader.isDemo && <span className="tag shrink-0">Demo</span>}
              <ChevronRight size={13} aria-hidden="true" className="text-muted shrink-0" />
            </div>
            <div className="text-xs text-muted truncate">@{r.leader.username}</div>
          </div>
        </div>

        <span
          className={`tag shrink-0 ${
            isActive
              ? "tag-accent"
              : isPaused
              ? "tag-warn"
              : ""
          }`}
        >
          {r.status.charAt(0) + r.status.slice(1).toLowerCase()}
        </span>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-3 gap-3">
        <div className="flex flex-col gap-1 min-w-0">
          <span className="label">Allocated</span>
          <span className="text-sm tabular-nums font-semibold text-ink">
            {formatCurrency(r.allocatedFunds)}
          </span>
        </div>
        <div className="flex flex-col gap-1 min-w-0">
          <span className="label">Remaining</span>
          <span className="text-sm tabular-nums font-semibold text-ink-2">
            {formatCurrency(r.remainingFunds)}
          </span>
        </div>
        <div className="flex flex-col gap-1 min-w-0">
          <span className="label">Invested</span>
          <span className="text-sm tabular-nums font-semibold text-ink">
            {formatCurrency(invested)}
          </span>
        </div>
      </div>

      {/* Trade stats */}
      {r.stats && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
          <span className="text-muted">
            {r.stats.totalCopyTrades} trades
          </span>
          <span className="text-ink-2">
            {r.stats.executed} executed
          </span>
          {r.stats.failed > 0 && (
            <span className="text-error">
              {r.stats.failed} failed
            </span>
          )}
          {r.stats.pending > 0 && (
            <span className="text-warn">
              {r.stats.pending} pending
            </span>
          )}
        </div>
      )}

      {/* Config badges */}
      <div className="flex flex-wrap gap-1.5">
        <Badge label={`Delay: ${r.tradeDelay === "NONE" ? "Instant" : r.tradeDelay}`} />
        <Badge label={r.proportionalSizing ? "Proportional" : "Fixed size"} />
        {r.copySells && <Badge label="Copy sells" />}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2 pt-4 border-t border-rule">
        {isActive && (
          <button
            type="button"
            onClick={() => onPause(r.id)}
            className="btn btn-secondary btn-sm"
          >
            <Pause size={13} aria-hidden="true" /> Pause
          </button>
        )}
        {isPaused && (
          <button
            type="button"
            onClick={() => onResume(r.id)}
            className="btn btn-secondary btn-sm"
          >
            <Play size={13} aria-hidden="true" /> Resume
          </button>
        )}
        <button
          type="button"
          onClick={() => onStop(r.id)}
          className="btn btn-danger btn-sm"
        >
          <Square size={13} aria-hidden="true" /> Stop
        </button>
      </div>
    </div>
  );
}

function Badge({ label }: { label: string }) {
  return (
    <span className="tag tabular-nums">
      {label}
    </span>
  );
}
