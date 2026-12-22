"use client";

import { useState } from "react";
import { ArrowRight, Newspaper, Scan, X } from "lucide-react";
import type { NewsArticle } from "@/lib/api";
import type { Bar } from "@/lib/indicators";
import type { DetectedPattern } from "@/lib/patterns";

// The chart's two side panels. On phones each lies over the chart instead of squeezing it.

export function PatternsPanel({ patterns, bars, onClose, onRescan }: {
  patterns: DetectedPattern[];
  /** The bars the patterns were found in, for their dates and the empty-state advice. */
  bars: Bar[];
  onClose: () => void;
  onRescan: () => void;
}) {
  return (
        <aside
          aria-labelledby="chart-patterns-title"
          className="absolute inset-y-0 right-0 z-30 w-[min(280px,85%)] sm:static sm:z-auto sm:w-[280px] shrink-0 border-l border-rule bg-paper-2 overflow-auto flex flex-col"
        >
          <div className="panel-head sticky top-0 bg-paper-2 z-10">
            <div className="flex items-center gap-2 min-w-0">
              <Scan size={14} aria-hidden="true" className="text-muted shrink-0" />
              <h2 id="chart-patterns-title" className="panel-title">
                Detected Patterns
              </h2>
              <span className="text-xs text-muted tabular-nums">({patterns.length})</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close patterns"
              className="btn btn-ghost btn-icon"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          {patterns.length === 0 ? (
            <div className="empty flex-1 justify-center">
              <Scan size={22} aria-hidden="true" className="text-muted" />
              <span className="empty-title">No patterns detected</span>
              <p className="text-xs text-muted leading-relaxed">
                {bars.length < 20 ? (
                  <>
                    Not enough bars to analyse ({bars.length}/20 minimum).
                    Try a longer timeframe like <span className="font-semibold text-ink-2">6M</span> or <span className="font-semibold text-ink-2">1Y</span>.
                  </>
                ) : (
                  <>
                    The current {bars.length} bars don&apos;t match any of the 7 classical patterns.
                    Try a different symbol, a longer timeframe, or a different date range via replay mode.
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={onRescan}
                className="btn btn-secondary btn-sm mt-2"
              >
                Re-scan
              </button>
            </div>
          ) : (
            <div className="flex-1 divide-y divide-rule">
              {patterns.map((p, i) => (
                <div key={i} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-semibold text-ink">
                      {p.label}
                    </span>
                    <span
                      className="tag"
                    >
                      {p.bias.charAt(0).toUpperCase() + p.bias.slice(1)}
                    </span>
                  </div>
                  <div className="text-xs text-muted tabular-nums">
                    {barDate(bars[p.startIndex]?.time)} to {barDate(bars[p.endIndex]?.time)}
                  </div>
                  <p className="mt-1 text-xs text-ink-2">{p.fit}</p>
                </div>
              ))}
            </div>
          )}
          <div className="px-4 py-2 border-t border-rule text-xs text-muted">
            Shapes found by simple rules on this range. They describe the past and don&apos;t predict what happens next.
          </div>
        </aside>
  );
}

export function NewsPanel({ symbol, articles, error, onClose, onJump }: {
  symbol: string;
  articles: NewsArticle[];
  error: boolean;
  onClose: () => void;
  /** Scroll the chart to the bar nearest the article's date. */
  onJump: (article: NewsArticle) => void;
}) {
  return (
        <aside
          aria-labelledby="chart-news-title"
          className="absolute inset-y-0 right-0 z-30 w-[min(300px,85%)] sm:static sm:z-auto sm:w-[300px] shrink-0 border-l border-rule bg-paper-2 overflow-auto flex flex-col"
        >
          <div className="panel-head sticky top-0 bg-paper-2 z-10">
            <div className="flex items-center gap-2 min-w-0">
              <Newspaper size={14} aria-hidden="true" className="text-muted shrink-0" />
              <h2 id="chart-news-title" className="panel-title">
                Recent News
              </h2>
              <span className="text-xs text-muted tabular-nums">({articles.length})</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close news"
              className="btn btn-ghost btn-icon"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          {error ? (
            <div className="empty flex-1 justify-center" role="alert">
              <Newspaper size={22} aria-hidden="true" className="text-muted" />
              <span className="empty-title">News didn&apos;t load</span>
              <p className="text-xs text-muted">
                Close and reopen this panel to try again.
              </p>
            </div>
          ) : articles.length === 0 ? (
            <div className="empty flex-1 justify-center">
              <Newspaper size={22} aria-hidden="true" className="text-muted" />
              <span className="empty-title">No recent news</span>
              <p className="text-xs text-muted">
                No articles available for {symbol}. Try a different symbol.
              </p>
            </div>
          ) : (
            <div className="flex-1 divide-y divide-rule">
              {articles.map((article, i) => (
                <NewsItem
                  key={i}
                  article={article}
                  onJumpToBar={() => onJump(article)}
                />
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 px-4 py-2 border-t border-rule text-xs text-muted">
            <span>Click article to open</span>
            <span>Click arrow to jump on chart</span>
          </div>
        </aside>
  );
}

/** A bar's date for reading ("12 Mar 2026"). Plain dates are taken as local days, not UTC midnight. */
function barDate(time: string | number | undefined): string {
  if (time === undefined) return "";
  let date: Date;
  if (typeof time === "number") date = new Date(time * 1000);
  else if (/^\d{4}-\d{2}-\d{2}$/.test(time)) {
    const [y, m, d] = time.split("-").map(Number);
    date = new Date(y, m - 1, d);
  } else date = new Date(time);
  return isNaN(date.getTime())
    ? String(time)
    : date.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

// --- News article card ---
function NewsItem({
  article,
  onJumpToBar,
}: {
  article: NewsArticle;
  onJumpToBar: () => void;
}) {
  const date = new Date(article.publishedAt);
  const isValid = !isNaN(date.getTime());
  // The age is measured from when the card mounted, so re-renders don't change it.
  const [now] = useState(() => Date.now());
  const ageMs = isValid ? now - date.getTime() : 0;
  const ageLabel = !isValid
    ? ""
    : ageMs < 3600_000
    ? `${Math.max(1, Math.floor(ageMs / 60_000))}m ago`
    : ageMs < 86400_000
    ? `${Math.floor(ageMs / 3600_000)}h ago`
    : ageMs < 604800_000
    ? `${Math.floor(ageMs / 86400_000)}d ago`
    : date.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });

  return (
    <div className="group relative flex gap-3 px-4 py-3 hover:bg-paper-3/40 transition-colors">
      {article.thumbnail ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={article.thumbnail}
          alt=""
          className="w-14 h-14 rounded-md object-cover shrink-0 bg-paper-3"
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = "none";
          }}
        />
      ) : (
        <div className="w-14 h-14 rounded-md bg-paper-3 shrink-0 flex items-center justify-center" aria-hidden="true">
          <Newspaper size={18} className="text-muted" />
        </div>
      )}
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <a
          href={article.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-semibold text-ink leading-snug line-clamp-3 hover:underline underline-offset-4 rounded-sm"
        >
          {article.title}
        </a>
        <div className="flex items-center gap-3 text-xs text-muted">
          <span className="font-semibold truncate max-w-[120px]">
            {article.source}
          </span>
          <span className="tabular-nums">{ageLabel}</span>
        </div>
        <button
          type="button"
          onClick={onJumpToBar}
          className="inline-flex items-center gap-1 self-start mt-0.5 text-xs font-medium text-ink-2 hover:text-ink hover:underline underline-offset-4 rounded-sm transition-colors"
        >
          <ArrowRight size={12} aria-hidden="true" />
          Jump to chart
        </button>
      </div>
    </div>
  );
}
