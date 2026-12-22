"use client";

import { formatCurrency, getSymbolCurrency } from "@/lib/utils";

export interface FeedItem {
  id: string;
  trader: { username: string; name: string; avatarUrl: string | null };
  tradeType: string;
  symbol: string;
  name: string;
  shares: number;
  price: number;
  total: number;
  executedAt: string;
}

interface Props {
  item: FeedItem;
  onCopyTrade?: (item: FeedItem) => void;
}

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function SocialFeedCard({ item, onCopyTrade }: Props) {
  const isBuy = item.tradeType === "BUY";

  return (
    <div className="list-row items-start py-4">
      {/* Avatar */}
      {item.trader.avatarUrl ? (
        <img
          src={item.trader.avatarUrl}
          alt=""
          className="w-9 h-9 shrink-0 rounded-full object-cover"
        />
      ) : (
        <span className="avatar w-9 h-9" aria-hidden="true">
          {item.trader.name?.slice(0, 2).toUpperCase() || "?"}
        </span>
      )}

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-sm font-semibold text-ink">
            {item.trader.name || item.trader.username}
          </span>
          <span className="text-xs text-muted">
            @{item.trader.username}
          </span>
          <span className="text-xs text-muted tabular-nums">
            {timeAgo(item.executedAt)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 mt-1.5 text-xs tabular-nums">
          <span className="tag">
            {item.tradeType.charAt(0) + item.tradeType.slice(1).toLowerCase()}
          </span>
          <span className="text-ink-2">
            {item.shares} shares of
          </span>
          <span className="ticker">
            {item.symbol}
          </span>
          <span className="text-muted">
            @ {formatCurrency(item.price, false, { currency: getSymbolCurrency(item.symbol) })}
          </span>
        </div>

        <div className="flex flex-wrap gap-x-3 text-xs text-muted mt-1 tabular-nums">
          <span>{item.name}</span>
          <span>Total: ${item.total.toLocaleString()}</span>
        </div>
      </div>

      {/* Quick copy */}
      {onCopyTrade && (
        <button
          type="button"
          onClick={() => onCopyTrade(item)}
          className="btn btn-secondary btn-sm shrink-0"
        >
          Copy
        </button>
      )}
    </div>
  );
}
