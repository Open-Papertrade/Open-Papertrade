"use client";

import { ArrowUpRight, ArrowDownLeft } from "lucide-react";

interface TransactionItemProps {
  title: string;
  time: string;
  amount: string;
  badgeText: string;
  isBuy: boolean;
}

// One row in a list of transactions; sits inside a panel, so it carries a hairline, not a card.
export default function TransactionItem({
  title,
  time,
  amount,
  badgeText,
  isBuy,
}: TransactionItemProps) {
  return (
    <div className="list-row">
      {/* Icon */}
      {isBuy ? (
        <ArrowUpRight size={16} aria-hidden="true" className="text-muted shrink-0" />
      ) : (
        <ArrowDownLeft size={16} aria-hidden="true" className="text-muted shrink-0" />
      )}

      {/* Info */}
      <div className="flex flex-col gap-0.5 flex-1 min-w-0">
        <span className="text-sm font-medium text-ink truncate">
          {title}
        </span>
        <span className="text-xs text-muted tabular-nums">{time}</span>
      </div>

      {/* Amount and Badge */}
      <div className="flex flex-col items-end gap-1">
        <span className="tag">
          {badgeText}
        </span>
        <span className="text-sm font-medium tabular-nums text-ink">
          {amount}
        </span>
      </div>
    </div>
  );
}
