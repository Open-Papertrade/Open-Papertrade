"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  Trophy, Loader2, Globe, Users, ArrowUpRight, TrendingUp, TrendingDown,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import PageHeader from "@/components/PageHeader";
import { usePortfolio } from "@/context/PortfolioContext";
import { userAPI, type LeaderboardEntry, type LeaderboardResponse, type UserStats, API_HOST } from "@/lib/api";
import { formatCurrency, formatWinRate } from "@/lib/utils";

type SortOption = 'portfolio_return' | 'realized_profit' | 'total_trades' | 'win_rate' | 'xp';

const SORT_OPTIONS: { value: SortOption; label: string }[] = [
  { value: 'portfolio_return', label: 'Return %' },
  { value: 'realized_profit', label: 'Profit' },
  { value: 'total_trades', label: 'Trades' },
  { value: 'win_rate', label: 'Win Rate' },
  { value: 'xp', label: 'XP' },
];

// The ranking table: one grid for the head and every row. Below its natural width it scrolls
// inside its panel rather than squeezing the columns.
const TABLE_COLS = "grid grid-cols-[64px_minmax(220px,1fr)_180px_120px_130px_100px_100px] gap-4 px-6";
const TABLE_MIN_W = "min-w-[1058px]";

export default function LeaderboardPage() {
  const { user } = usePortfolio();
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [totalTraders, setTotalTraders] = useState(0);
  const [sortBy, setSortBy] = useState<SortOption>('portfolio_return');
  const [scope, setScope] = useState<'global' | 'friends'>('global');
  const [isLoading, setIsLoading] = useState(true);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [minimums, setMinimums] = useState<LeaderboardResponse['minimums']>();
  const [progress, setProgress] = useState<LeaderboardResponse['myProgress']>(null);
  const [loadError, setLoadError] = useState(false);

  const fetchLeaderboard = useCallback(
    async (sort: SortOption, currentScope: 'global' | 'friends') => {
      setIsLoading(true);
      setLoadError(false);
      try {
        const leaderboardPromise = currentScope === 'friends'
          ? userAPI.getFriendsLeaderboard(sort, 100)
          : userAPI.getLeaderboard(sort, 100);
        const [leaderboardRes, statsRes] = await Promise.all([
          leaderboardPromise,
          userAPI.getStats().catch(() => null),
        ]);
        setLeaderboard(leaderboardRes.leaderboard);
        setTotalTraders(leaderboardRes.totalTraders);
        setMinimums(leaderboardRes.minimums);
        setProgress(leaderboardRes.myProgress ?? null);
        setStats(statsRes);
      } catch (err) {
        console.error("Failed to fetch leaderboard:", err);
        setLeaderboard([]);
        setLoadError(true);
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    fetchLeaderboard(sortBy, scope);
  }, [sortBy, scope, fetchLeaderboard]);

  const currentUserEntry = useMemo(
    () => leaderboard.find(e => e.isCurrentUser),
    [leaderboard]
  );

  const podium = leaderboard.slice(0, 3);
  const rest = leaderboard.slice(3);

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        <PageHeader
          title="Leaderboard"
          subtitle="Compete with other traders and climb the ranks"
        />

        {/* ── Your rank ──────────────────────────────────────────────── */}
        {stats && (
          <section className="panel overflow-hidden" aria-labelledby="lb-your-rank">
            <div className="panel-head">
              <h2 id="lb-your-rank" className="panel-title">
                Your rank
              </h2>
              {currentUserEntry && (
                <span className="text-xs tabular-nums text-muted">
                  {currentUserEntry.position} of {totalTraders}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
              <StatTile
                label="Position"
                value={currentUserEntry ? `#${currentUserEntry.position}` : '--'}
              />
              <StatTile
                label="Level"
                value={`Lv.${stats.rank.level}`}
                sub={stats.rank.rank}
              />
              <StatTile
                label="XP"
                value={stats.rank.xp.toLocaleString()}
              />
              <StatTile
                label="Return"
                value={
                  currentUserEntry
                    ? `${currentUserEntry.portfolioReturn >= 0 ? '+' : ''}${currentUserEntry.portfolioReturn}%`
                    : '--'
                }
                tone={
                  currentUserEntry
                    ? (currentUserEntry.portfolioReturn >= 0 ? 'up' : 'down')
                    : undefined
                }
              />
              <StatTile label="Win Rate" value={formatWinRate(stats.winRate)} />
              <StatTile label="Trades" value={String(stats.totalTrades)} />
            </div>
            {scope === 'global' && progress && !progress.qualified && (
              <p className="px-6 py-3 border-t border-rule text-sm text-ink-2">
                You&apos;ll appear on the global list once you&apos;ve made {progress.tradesNeeded} trades
                and your first trade is {progress.daysNeeded} days old. So far:{' '}
                <span className="tabular-nums">{Math.min(progress.trades, progress.tradesNeeded)} of {progress.tradesNeeded}</span> trades,{' '}
                <span className="tabular-nums">{Math.min(progress.days, progress.daysNeeded)} of {progress.daysNeeded}</span> days.
              </p>
            )}
          </section>
        )}

        {/* ── Filter bar ─────────────────────────────────────────────── */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="seg" role="group" aria-label="Scope">
            <ScopeButton active={scope === 'global'} onClick={() => setScope('global')} icon={<Globe size={13} aria-hidden="true" />}>
              Global
            </ScopeButton>
            <ScopeButton active={scope === 'friends'} onClick={() => setScope('friends')} icon={<Users size={13} aria-hidden="true" />}>
              Friends
            </ScopeButton>
          </div>

          <span className="hidden sm:block w-px h-5 bg-rule" aria-hidden="true" />

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
            <span id="lb-sort-label" className="label">Sort by</span>
            <div className="seg" role="group" aria-labelledby="lb-sort-label">
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setSortBy(opt.value)}
                  aria-pressed={sortBy === opt.value}
                  className={`seg-item ${sortBy === opt.value ? "is-active" : ""}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="ml-auto text-xs tabular-nums text-muted">
            {isLoading ? '…' : `${leaderboard.length} of ${totalTraders} traders`}
          </div>
        </div>

        {/* ── Loading ────────────────────────────────────────────────── */}
        {isLoading && (
          <div className="flex items-center justify-center py-20" role="status" aria-label="Loading leaderboard">
            <Loader2 aria-hidden="true" className="w-6 h-6 animate-spin motion-reduce:animate-none text-accent" />
          </div>
        )}

        {/* ── Load error ─────────────────────────────────────────────── */}
        {!isLoading && loadError && (
          <div className="panel">
            <div className="empty py-16" role="alert">
              <span className="empty-title">The leaderboard didn&apos;t load.</span>
              <span>Check your connection, then try again.</span>
              <button type="button" className="btn btn-secondary mt-2" onClick={() => fetchLeaderboard(sortBy, scope)}>
                Try again
              </button>
            </div>
          </div>
        )}

        {/* ── Empty state ────────────────────────────────────────────── */}
        {!isLoading && !loadError && leaderboard.length === 0 && (
          <div className="panel">
            <div className="empty py-16">
              {scope === 'friends' ? (
                <>
                  <Users size={28} aria-hidden="true" className="text-muted mb-1" />
                  <span className="empty-title">No friends on the leaderboard yet.</span>
                  <Link
                    href="/friends"
                    className="text-sm font-medium text-accent rounded-sm hover:underline focus-visible:underline underline-offset-4"
                  >
                    Find and add friends
                  </Link>
                </>
              ) : (
                <>
                  <Trophy size={28} aria-hidden="true" className="text-muted mb-1" />
                  <span className="empty-title">No one has qualified yet.</span>
                  {minimums && (
                    <span>
                      Traders appear here after {minimums.trades} trades, once their first trade is {minimums.days} days old.
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* ── Podium ─────────────────────────────────────────────────── */}
        {!isLoading && podium.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* #1 sits between #2 and #3 on desktop and first on a phone; an empty
                place keeps its column so a short podium does not slide sideways. */}
            {[podium[1], podium[0], podium[2]].map((entry, i) => {
              if (!entry) return <div key={`ph-${i}`} className={`hidden md:block ${PLACEHOLDER_ORDER[i]}`} />;
              const rank = entry.position;
              return (
                <PodiumCard key={entry.userId} entry={entry} sortBy={sortBy}
                            elevated={rank === 1}
                            positionOrder={rank === 1 ? 2 : rank === 2 ? 1 : 3} />
              );
            })}
          </div>
        )}

        {/* ── Rest of the table ──────────────────────────────────────── */}
        {!isLoading && rest.length > 0 && (
          <div className="panel overflow-hidden">
            <div className="overflow-x-auto">
              <div className={TABLE_MIN_W}>
                {/* Header */}
                <div className={`${TABLE_COLS} py-2.5 border-b border-rule`}>
                  <ColHead>Rank</ColHead>
                  <ColHead>Trader</ColHead>
                  <ColHead>Level</ColHead>
                  <ColHead align="right">Return %</ColHead>
                  <ColHead align="right">Profit</ColHead>
                  <ColHead align="center">Trades</ColHead>
                  <ColHead align="center">Win Rate</ColHead>
                </div>

                {rest.map((entry) => (
                  <LeaderRow key={entry.userId} entry={entry} sortBy={sortBy} />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── Footer ─────────────────────────────────────────────────── */}
        {!isLoading && leaderboard.length > 0 && (
          <div className="text-center pb-6">
            <span className="text-xs tabular-nums text-muted">
              Showing {leaderboard.length} of {totalTraders} traders
              {scope === 'global' && minimums && minimums.trades + minimums.days > 0 &&
                `, each with at least ${minimums.trades} trades over ${minimums.days} days`}
            </span>
          </div>
        )}
      </main>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────── */

function ScopeButton({
  active, onClick, icon, children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`seg-item ${active ? "is-active" : ""}`}
    >
      {icon}
      {children}
    </button>
  );
}

function ColHead({
  children, align = 'left',
}: {
  children: React.ReactNode;
  align?: 'left' | 'right' | 'center';
}) {
  const alignCls = align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : '';
  return (
    <span className={`text-xs font-medium text-muted ${alignCls}`}>
      {children}
    </span>
  );
}

function StatTile({
  label, value, sub, tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'up' | 'down';
}) {
  return (
    <div className="stat px-4">
      <span className="label">{label}</span>
      <span className={`text-xl font-semibold tabular-nums ${tone ?? 'text-ink'}`}>
        {value}
      </span>
      {sub && (
        <span className="text-xs text-muted">
          {sub}
        </span>
      )}
    </div>
  );
}

/* ── Podium card ──────────────────────────────────────────────────── */

// Column order on desktop (#2, #1, #3); on a phone #1 leads and the rest follow in rank order.
const PODIUM_ORDER: Record<1 | 2 | 3, string> = {
  1: 'md:order-1',
  2: 'order-first md:order-2',
  3: 'md:order-3',
};
const PLACEHOLDER_ORDER = ['md:order-1', 'md:order-2', 'md:order-3'];

function PodiumCard({
  entry, sortBy, elevated, positionOrder,
}: {
  entry: LeaderboardEntry;
  sortBy: SortOption;
  elevated?: boolean;
  positionOrder: 1 | 2 | 3;
}) {
  const rank = entry.position;

  const metricValue =
    sortBy === 'portfolio_return' ? `${entry.portfolioReturn >= 0 ? '+' : ''}${entry.portfolioReturn}%` :
    sortBy === 'realized_profit' ? formatCurrency(entry.realizedProfit, false, { sourceCurrency: "USD" }) :
    sortBy === 'total_trades' ? `${entry.totalTrades} trades` :
    sortBy === 'win_rate' ? (entry.winRate === null ? 'No sells yet' : `${entry.winRate}% wins`) :
    `${entry.xp.toLocaleString()} XP`;

  // Signed figures carry up/down; counts and rates stay ink.
  const metricTone =
    sortBy === 'portfolio_return' ? (entry.portfolioReturn >= 0 ? 'up' : 'down') :
    sortBy === 'realized_profit' ? (entry.realizedProfit >= 0 ? 'up' : 'down') :
    'text-ink';

  return (
    <Link
      href={`/trader/${entry.username}`}
      className={`panel block p-5 transition-colors hover:bg-paper-3 hover:border-rule-2 ${
        elevated ? '' : 'md:mt-4'
      } ${PODIUM_ORDER[positionOrder]}`}
    >
      <div className="flex items-start gap-4">
        {/* Position */}
        <span className="h-10 min-w-6 flex items-center text-2xl font-semibold tabular-nums leading-none text-ink">
          {rank}
        </span>

        {/* Avatar + name */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-3 mb-3">
            {entry.avatarUrl ? (
              <img
                src={entry.avatarUrl.startsWith('http') ? entry.avatarUrl : `${API_HOST}${entry.avatarUrl}`}
                alt={entry.name}
                className="w-10 h-10 rounded-full object-cover shrink-0"
              />
            ) : (
              <span className="avatar w-10 h-10" aria-hidden="true">{entry.initials}</span>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-semibold text-ink truncate">
                  {entry.name}
                </span>
                {entry.isDemo && <span className="tag shrink-0">Demo</span>}
                {entry.isCurrentUser && (
                  <span className="tag tag-accent shrink-0">
                    You
                  </span>
                )}
              </div>
              <div className="text-xs text-muted truncate">@{entry.username}</div>
            </div>
          </div>

          {/* Level */}
          <div className="tag tabular-nums mb-3">
            Lv.{entry.level} {entry.rank}
          </div>

          {/* Primary metric */}
          <div className="mt-1">
            <div className="label mb-1">
              {SORT_OPTIONS.find(o => o.value === sortBy)?.label}
            </div>
            <div className={`text-2xl font-semibold tabular-nums ${metricTone}`}>
              {metricValue}
            </div>
          </div>

          {/* Secondary metrics row */}
          <div className="mt-3 pt-3 border-t border-rule grid grid-cols-3 gap-1">
            <MiniMetric label="Trades" value={String(entry.totalTrades)} />
            <MiniMetric label="Win" value={formatWinRate(entry.winRate, "—")} />
            <MiniMetric label="XP" value={entry.xp.toLocaleString()} />
          </div>
        </div>

        <ArrowUpRight size={14} aria-hidden="true" className="text-muted shrink-0" />
      </div>
    </Link>
  );
}

function MiniMetric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className="text-sm font-semibold tabular-nums text-ink">
        {value}
      </div>
    </div>
  );
}

/* ── Regular table row ────────────────────────────────────────────── */

function LeaderRow({ entry }: { entry: LeaderboardEntry; sortBy: SortOption }) {
  const returnPositive = entry.portfolioReturn >= 0;
  const profitPositive = entry.realizedProfit >= 0;

  return (
    <Link
      href={`/trader/${entry.username}`}
      className={`${TABLE_COLS} py-3.5 items-center border-b border-rule last:border-b-0 transition-colors focus-visible:-outline-offset-2 ${
        entry.isCurrentUser ? 'bg-accent/10' : 'hover:bg-paper-3'
      }`}
    >
      {/* Rank */}
      <span className="text-sm font-semibold tabular-nums text-ink-2">
        {entry.position}
      </span>

      {/* Trader */}
      <div className="flex items-center gap-3 min-w-0">
        {entry.avatarUrl ? (
          <img
            src={entry.avatarUrl.startsWith('http') ? entry.avatarUrl : `${API_HOST}${entry.avatarUrl}`}
            alt={entry.name}
            className="w-8 h-8 rounded-full object-cover shrink-0"
          />
        ) : (
          <span className="avatar w-8 h-8" aria-hidden="true">{entry.initials}</span>
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-medium text-ink truncate">
              {entry.name}
            </span>
            {entry.isDemo && <span className="tag shrink-0">Demo</span>}
            {entry.isCurrentUser && (
              <span className="tag tag-accent shrink-0">
                You
              </span>
            )}
          </div>
          <div className="text-xs text-muted truncate">@{entry.username}</div>
        </div>
      </div>

      {/* Level */}
      <div className="flex items-center min-w-0">
        <span className="tag tabular-nums">
          Lv.{entry.level} {entry.rank}
        </span>
      </div>

      {/* Return % */}
      <div className="text-right">
        <span
          className={`inline-flex items-center justify-end gap-1 text-sm font-semibold tabular-nums ${
            returnPositive ? 'up' : 'down'
          }`}
        >
          {returnPositive ? (
            <TrendingUp size={12} aria-hidden="true" />
          ) : (
            <TrendingDown size={12} aria-hidden="true" />
          )}
          {returnPositive ? '+' : ''}
          {entry.portfolioReturn}%
        </span>
      </div>

      {/* Profit */}
      <div className="text-right">
        <span className={`text-sm tabular-nums ${profitPositive ? 'up' : 'down'}`}>
          {profitPositive ? '+' : ''}
          {formatCurrency(entry.realizedProfit, false, { sourceCurrency: "USD" })}
        </span>
      </div>

      {/* Trades */}
      <div className="text-center">
        <span className="text-sm tabular-nums text-ink">{entry.totalTrades}</span>
      </div>

      {/* Win Rate */}
      <div className="text-center">
        <span className="text-sm tabular-nums text-ink" title={entry.winRate === null ? "No sells yet" : undefined}>
          {formatWinRate(entry.winRate, "—")}
        </span>
      </div>
    </Link>
  );
}
