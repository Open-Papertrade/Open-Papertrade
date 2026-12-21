"use client";

import { useState, useEffect } from "react";
import { Newspaper, ExternalLink } from "lucide-react";
import { stockAPI, NewsArticle } from "@/lib/api";

function timeAgo(dateStr: string): string {
  if (!dateStr) return "";
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diffMs = now - then;
  if (diffMs < 0 || isNaN(diffMs)) return "";

  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;

  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} />;
}

function LoadingSkeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4" role="status">
      <span className="visually-hidden">Loading news…</span>
      {/* Hero skeleton */}
      <div className="flex flex-col gap-3">
        <Skeleton className="w-full h-48 rounded-md" />
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-3 w-24" />
      </div>
      {/* Right column skeletons */}
      <div className="flex flex-col gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex gap-3 p-2.5 flex-1">
            <Skeleton className="w-18 h-full min-h-12 shrink-0" />
            <div className="flex-1 flex flex-col gap-2 justify-center">
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-2/3" />
              <Skeleton className="h-3 w-20" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Source and age, set apart by space rather than a separator glyph.
function ArticleMeta({ article }: { article: NewsArticle }) {
  if (!article.source && !article.publishedAt) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
      {article.source && <span className="font-medium text-ink-2">{article.source}</span>}
      {article.publishedAt && (
        <span className="text-muted tabular-nums">{timeAgo(article.publishedAt)}</span>
      )}
    </div>
  );
}

function HeroArticle({ article }: { article: NewsArticle }) {
  return (
    <a
      href={article.url}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex flex-col gap-3 rounded-md"
    >
      {/* Hero image */}
      <div className="relative w-full flex-1 min-h-48 overflow-hidden rounded-md bg-paper">
        {article.thumbnail ? (
          <img
            src={article.thumbnail}
            alt=""
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <Newspaper size={32} aria-hidden="true" className="text-muted" />
          </div>
        )}
      </div>

      {/* Content */}
      <div className="flex flex-col gap-2">
        <h3 className="text-base font-semibold text-ink leading-snug line-clamp-2 group-hover:underline underline-offset-4 decoration-1">
          {article.title}
        </h3>
        <ArticleMeta article={article} />
      </div>
    </a>
  );
}

function ArticleRow({ article }: { article: NewsArticle }) {
  return (
    <a
      href={article.url}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex gap-3 p-2.5 rounded-md hover:bg-paper-3 transition-colors"
    >
      {/* Thumbnail */}
      <div className="w-18 h-full min-h-12 rounded-sm overflow-hidden shrink-0 bg-paper">
        {article.thumbnail ? (
          <img
            src={article.thumbnail}
            alt=""
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Newspaper size={14} aria-hidden="true" className="text-muted" />
          </div>
        )}
      </div>

      {/* Text content */}
      <div className="flex-1 min-w-0 flex flex-col justify-center gap-1.5">
        <p className="text-sm font-medium text-ink leading-snug line-clamp-2">
          {article.title}
        </p>
        <ArticleMeta article={article} />
      </div>

      {/* External link icon */}
      <ExternalLink
        size={13}
        aria-hidden="true"
        className="text-muted shrink-0 self-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity"
      />
    </a>
  );
}

function SecondaryCard({ article }: { article: NewsArticle }) {
  return (
    <a
      href={article.url}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex flex-col gap-2.5 rounded-md"
    >
      <div className="relative w-full h-28 overflow-hidden rounded-md bg-paper">
        {article.thumbnail ? (
          <img
            src={article.thumbnail}
            alt=""
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Newspaper size={20} aria-hidden="true" className="text-muted" />
          </div>
        )}
      </div>
      <div className="flex-1 flex flex-col justify-between gap-2">
        <p className="text-sm font-medium text-ink leading-snug line-clamp-2 group-hover:underline underline-offset-4 decoration-1">
          {article.title}
        </p>
        <ArticleMeta article={article} />
      </div>
    </a>
  );
}

export default function StockNews({ symbol }: { symbol: string }) {
  const [articles, setArticles] = useState<NewsArticle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  // A new symbol starts a new request: reset the request state while rendering, not in the effect.
  const [prevSymbol, setPrevSymbol] = useState(symbol);
  if (symbol !== prevSymbol) {
    setPrevSymbol(symbol);
    setLoading(true);
    setError(false);
  }

  useEffect(() => {
    let cancelled = false;

    stockAPI
      .getNews(symbol)
      .then((res) => {
        if (!cancelled) setArticles(res.articles);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [symbol]);

  // Layout split: hero (1st), secondary cards (2nd-3rd), remaining rows
  const heroArticle = articles[0];
  const sideArticles = articles.slice(1, 5);
  const secondaryCards = articles.slice(5, 7);
  const remainingArticles = articles.slice(7);

  return (
    <div className="panel">
      {/* Section header */}
      <div className="panel-head">
        <h2 className="panel-title">Latest news</h2>
        {!loading && articles.length > 0 && (
          <span className="text-xs tabular-nums text-muted">
            {articles.length} article{articles.length !== 1 && "s"}
          </span>
        )}
      </div>

      <div className="panel-body">
        {loading ? (
          <LoadingSkeleton />
        ) : error ? (
          <div className="notice notice-error" role="status">
            <Newspaper size={16} aria-hidden="true" className="text-error shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-medium">Could not load news</p>
              <p className="text-xs text-muted mt-0.5">Try again later</p>
            </div>
          </div>
        ) : articles.length === 0 ? (
          <div className="empty">
            <Newspaper size={22} aria-hidden="true" className="text-muted" />
            <span className="empty-title">No news available</span>
            <span className="text-xs text-muted">News for {symbol} will appear here</span>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {/* Top row: Hero + side articles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Hero card (left) */}
              {heroArticle && <HeroArticle article={heroArticle} />}

              {/* Stacked article rows (right) */}
              {sideArticles.length > 0 && (
                <div className="flex flex-col gap-1 justify-between">
                  {sideArticles.map((article, idx) => (
                    <ArticleRow key={idx} article={article} />
                  ))}
                </div>
              )}
            </div>

            {/* Secondary cards row */}
            {secondaryCards.length > 0 && (
              <>
                <div className="h-px bg-rule" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {secondaryCards.map((article, idx) => (
                    <SecondaryCard key={idx} article={article} />
                  ))}
                </div>
              </>
            )}

            {/* Remaining articles as compact rows */}
            {remainingArticles.length > 0 && (
              <>
                <div className="h-px bg-rule" />
                <div className="flex flex-col gap-1">
                  {remainingArticles.map((article, idx) => (
                    <ArticleRow key={idx} article={article} />
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
