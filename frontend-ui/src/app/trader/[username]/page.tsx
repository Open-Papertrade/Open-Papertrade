"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  TrendingUp,
  Target,
  DollarSign,
  Calendar,
  Loader2,
  Award,
  Rocket,
  Flame,
  Briefcase,
  Shield,
  Gem,
  Sunrise,
  Layers,
  Activity,
  Crown,
  UserPlus,
  UserCheck,
  Clock,
  X,
  Copy,
  Users,
  Wallet,
  Package,
  Globe2,
  Sparkles,
  StopCircle,
  Lock,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import { userAPI, API_HOST, type PublicProfile, type Achievement, type FriendshipStatus } from "@/lib/api";
import { formatCurrency, CURRENCY_SYMBOLS, formatWinRate } from "@/lib/utils";
import CopyTradesModal from "@/components/copy-trading/CopyTradesModal";
import { usePortfolio } from "@/context/PortfolioContext";
import { useToast } from "@/components/Toast";

export default function PublicProfilePage() {
  const params = useParams();
  const username = params.username as string;

  const { user: viewer } = usePortfolio();
  const toast = useToast();

  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [friendStatus, setFriendStatus] = useState<FriendshipStatus | null>(null);
  const [friendLoading, setFriendLoading] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyBusy, setCopyBusy] = useState(false);

  const fetchProfile = useCallback(async () => {
    setIsLoading(true);
    setNotFound(false);
    try {
      const [data, status] = await Promise.all([
        userAPI.getPublicProfile(username),
        userAPI.getFriendshipStatus(username).catch(() => null),
      ]);
      setProfile(data);
      if (status) setFriendStatus(status);
    } catch {
      setNotFound(true);
    } finally {
      setIsLoading(false);
    }
  }, [username]);

  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  const handleSendRequest = async () => {
    setFriendLoading(true);
    try {
      const res = await userAPI.sendFriendRequest(username);
      if (res.status === 'accepted') {
        setFriendStatus({ status: 'accepted', friendshipId: res.friendshipId });
      } else {
        setFriendStatus({ status: 'pending', direction: 'outgoing', friendshipId: res.friendshipId });
      }
    } catch { /* ignore */ }
    setFriendLoading(false);
  };

  const handleAcceptRequest = async () => {
    if (!friendStatus || friendStatus.status !== 'pending') return;
    setFriendLoading(true);
    try {
      await userAPI.respondFriendRequest(friendStatus.friendshipId, 'accept');
      setFriendStatus({ status: 'accepted', friendshipId: friendStatus.friendshipId });
    } catch { /* ignore */ }
    setFriendLoading(false);
  };

  const handleRejectRequest = async () => {
    if (!friendStatus || friendStatus.status !== 'pending') return;
    setFriendLoading(true);
    try {
      await userAPI.respondFriendRequest(friendStatus.friendshipId, 'reject');
      setFriendStatus({ status: 'none' });
    } catch { /* ignore */ }
    setFriendLoading(false);
  };

  const handleCancelOrRemove = async () => {
    if (!friendStatus || !('friendshipId' in friendStatus)) return;
    setFriendLoading(true);
    try {
      await userAPI.removeFriend(friendStatus.friendshipId);
      setFriendStatus({ status: 'none' });
    } catch { /* ignore */ }
    setFriendLoading(false);
  };

  const handleStopCopy = async () => {
    if (!profile?.copyRelationshipId) return;
    const confirmStop = confirm(
      `Stop copying @${profile.username}?\n\nAllocated funds will be returned to your buying power.`
    );
    if (!confirmStop) return;
    setCopyBusy(true);
    try {
      await userAPI.stopCopyTrading(profile.copyRelationshipId);
      toast.success("Stopped copying", `@${profile.username}: allocated funds returned to your buying power.`);
      fetchProfile();
    } catch (e) {
      toast.error("Couldn't stop copying", (e instanceof Error && e.message) || "Please try again.");
    }
    setCopyBusy(false);
  };

  const formatMemberSince = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });
  };

  if (isLoading) {
    return (
      <div className="app-shell">
        <Sidebar />
        <main className="app-main items-center justify-center">
          <div role="status" aria-label="Loading profile">
            <Loader2 aria-hidden="true" className="w-8 h-8 animate-spin motion-reduce:animate-none text-accent" />
          </div>
        </main>
      </div>
    );
  }

  if (notFound || !profile) {
    return (
      <div className="app-shell">
        <Sidebar />
        <main className="app-main items-center justify-center gap-4 text-center">
          <Target size={28} aria-hidden="true" className="text-muted" />
          <h2 className="text-lg font-semibold text-ink">
            Trader not found
          </h2>
          <p className="text-sm text-muted">
            No trader with username @{username} exists.
          </p>
          <Link href="/leaderboard" className="btn btn-primary">
            <ArrowLeft size={16} aria-hidden="true" />
            Back to Leaderboard
          </Link>
        </main>
      </div>
    );
  }

  // One glyph per achievement. Earned ones take the accent (state); the rest stay muted.
  const badgeIcons: Record<string, React.ReactNode> = {
    first_trade: <Rocket size={20} />,
    trader_10: <Flame size={20} />,
    trader_50: <Briefcase size={20} />,
    trader_100: <Shield size={20} />,
    profit_1000: <Gem size={20} />,
    profit_10000: <Sunrise size={20} />,
    diversified_5: <Layers size={20} />,
    diversified_10: <TrendingUp size={20} />,
    watchlist_10: <Activity size={20} />,
    early_adopter: <Crown size={20} />,
  };

  const unlockedAchievements = profile.achievements.filter((a) => a.unlocked);
  const lockedAchievements = profile.achievements.filter((a) => !a.unlocked);

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        {/* Back link */}
        <Link
          href="/leaderboard"
          className="flex items-center gap-2 text-sm text-muted rounded-sm hover:text-ink transition-colors w-fit"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back to Leaderboard
        </Link>

        {/* Profile Header */}
        <div className="panel p-5 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-start gap-5 sm:gap-6">
            {/* Avatar */}
            {profile.avatarUrl ? (
              <img
                src={
                  profile.avatarUrl.startsWith("http")
                    ? profile.avatarUrl
                    : `${API_HOST}${profile.avatarUrl}`
                }
                alt={profile.name}
                className="w-20 h-20 rounded-full object-cover shrink-0"
              />
            ) : (
              <span className="avatar w-20 h-20 text-2xl" aria-hidden="true">
                {profile.initials}
              </span>
            )}

            {/* Info */}
            <div className="flex-1 min-w-0">
              <h1 className="page-title">
                {profile.name}
              </h1>
              {profile.isDemo && (
                <p className="text-sm text-ink-2 mt-1">
                  <span className="tag mr-1.5">Demo account</span>
                  Made to show the app off. Its trades are seeded, not a real person&apos;s.
                </p>
              )}
              <p className="text-sm text-muted mt-0.5">
                @{profile.username}
              </p>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-3">
                <span className="tag tabular-nums">
                  Lv.{profile.level} {profile.rank}
                </span>
                <span className="tag tabular-nums">
                  {profile.xp.toLocaleString()} XP
                </span>
                <span className="flex items-center gap-1.5 text-xs text-muted">
                  <Calendar size={12} aria-hidden="true" />
                  Member since {formatMemberSince(profile.memberSince)}
                </span>
              </div>
            </div>

            {/* Action buttons */}
            {friendStatus && friendStatus.status !== 'self' && (
              <div className="sm:ml-auto flex items-center gap-2 flex-wrap sm:justify-end">
                {/* Copy trades: the screen's one primary action */}
                {profile.isCopying ? (
                  <button
                    type="button"
                    onClick={handleStopCopy}
                    disabled={copyBusy}
                    className="group btn btn-secondary hover:text-down hover:border-down/45 focus-visible:text-down"
                  >
                    {copyBusy ? <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : (
                      <>
                        <UserCheck size={14} aria-hidden="true" className="group-hover:hidden group-focus-visible:hidden" />
                        <StopCircle size={14} aria-hidden="true" className="hidden group-hover:block group-focus-visible:block" />
                      </>
                    )}
                    <span className="group-hover:hidden group-focus-visible:hidden">Copying</span>
                    <span className="hidden group-hover:inline group-focus-visible:inline">Stop copying</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCopyOpen(true)}
                    className="btn btn-primary"
                  >
                    <Copy size={14} aria-hidden="true" />
                    Copy trades
                  </button>
                )}

                {/* Friend actions */}
                {friendStatus.status === 'none' && (
                  <button
                    type="button"
                    onClick={handleSendRequest}
                    disabled={friendLoading}
                    className="btn btn-secondary"
                  >
                    <UserPlus size={14} aria-hidden="true" />
                    Add friend
                  </button>
                )}
                {friendStatus.status === 'pending' && friendStatus.direction === 'outgoing' && (
                  <button
                    type="button"
                    onClick={handleCancelOrRemove}
                    disabled={friendLoading}
                    className="btn btn-secondary text-muted hover:text-down"
                  >
                    <Clock size={14} aria-hidden="true" />
                    Request sent
                  </button>
                )}
                {friendStatus.status === 'pending' && friendStatus.direction === 'incoming' && (
                  <>
                    <button
                      type="button"
                      onClick={handleAcceptRequest}
                      disabled={friendLoading}
                      className="btn btn-secondary"
                    >
                      <UserCheck size={14} aria-hidden="true" />
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={handleRejectRequest}
                      disabled={friendLoading}
                      aria-label="Decline friend request"
                      className="btn btn-ghost aspect-square px-0 hover:text-down"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </>
                )}
                {friendStatus.status === 'accepted' && (
                  <button
                    type="button"
                    onClick={handleCancelOrRemove}
                    disabled={friendLoading}
                    className="group btn btn-secondary hover:text-down hover:border-down/45 focus-visible:text-down"
                  >
                    <UserCheck size={14} aria-hidden="true" />
                    <span className="group-hover:hidden group-focus-visible:hidden">Friends</span>
                    <span className="hidden group-hover:inline group-focus-visible:inline">Remove</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* About strip: extended context about the trader */}
          <div className="mt-6 pt-5 border-t border-rule grid grid-cols-2 md:grid-cols-6 gap-4">
            <ProfileFact
              icon={<Globe2 size={13} aria-hidden="true" />}
              label="Market"
              value={profile.market || "US"}
            />
            <ProfileFact
              icon={<Wallet size={13} aria-hidden="true" />}
              label="Currency"
              value={`${CURRENCY_SYMBOLS[profile.currency] || ""} ${profile.currency}`.trim()}
            />
            <ProfileFact
              icon={<Sparkles size={13} aria-hidden="true" />}
              label="Plan"
              value={profile.plan}
            />
            <ProfileFact
              icon={<Package size={13} aria-hidden="true" />}
              label="Open positions"
              value={String(profile.holdingsCount)}
            />
            <ProfileFact
              icon={<Users size={13} aria-hidden="true" />}
              label="Followers"
              value={profile.followersCount.toLocaleString()}
              sub={profile.copiersCount > 0 ? `${profile.copiersCount} copying` : undefined}
            />
            <ProfileFact
              icon={<DollarSign size={13} aria-hidden="true" />}
              label="Initial balance"
              value={formatCurrency(profile.initialBalance, false, { sourceCurrency: profile.currency || "USD" })}
            />
          </div>
        </div>

        {/* Stats: one strip, four figures */}
        <div className="stat-strip">
          <div className="stat">
            <span className="label">Portfolio Return</span>
            <span className={`figure-lg ${profile.portfolioReturn >= 0 ? "up" : "down"}`}>
              {profile.portfolioReturn >= 0 ? "+" : ""}
              {profile.portfolioReturn}%
            </span>
          </div>

          <div className="stat">
            <span className="label">Win Rate</span>
            <span className="figure-lg">
              {formatWinRate(profile.winRate)}
            </span>
          </div>

          <div className="stat">
            <span className="label">Total Trades</span>
            <span className="figure-lg">
              {profile.totalTrades}
            </span>
          </div>

          <div className="stat">
            <span className="label">Realized Profit</span>
            <span className={`figure-lg ${profile.realizedProfit >= 0 ? "up" : "down"}`}>
              {profile.realizedProfit >= 0 ? "+" : ""}
              {formatCurrency(profile.realizedProfit, false, { sourceCurrency: "USD" })}
            </span>
          </div>
        </div>

        {/* Copy Trades Modal */}
        <CopyTradesModal
          open={copyOpen}
          onClose={() => setCopyOpen(false)}
          trader={profile}
          onSuccess={fetchProfile}
        />

        {/* Achievements */}
        <section className="panel" aria-labelledby="trader-achievements">
          <div className="panel-head justify-start gap-3">
            <h2 id="trader-achievements" className="panel-title">
              Achievements
            </h2>
            <span className="text-xs tabular-nums text-muted">
              {unlockedAchievements.length}/{profile.achievements.length}{" "}
              unlocked
            </span>
          </div>

          <ul className="tile-grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
            {[...unlockedAchievements, ...lockedAchievements].map((achievement) => {
              const icon = badgeIcons[achievement.id] ?? <Award size={20} />;
              return (
                <li
                  key={achievement.id}
                  title={achievement.description}
                  className="flex flex-col items-center gap-3 px-3 py-5 text-center cursor-help"
                >
                  <span aria-hidden="true" className={achievement.unlocked ? "text-ink" : "text-muted"}>
                    {icon}
                  </span>

                  <div className="flex flex-col items-center gap-1">
                    <span
                      className={`text-xs font-semibold leading-tight ${
                        achievement.unlocked ? "text-ink" : "text-ink-2"
                      }`}
                    >
                      {achievement.name}
                    </span>
                    <span className="text-xs tabular-nums text-muted leading-snug max-w-[120px]">
                      {achievement.description}
                    </span>
                  </div>

                  {achievement.unlocked ? (
                    <span className="tag tag-accent mt-auto">Unlocked</span>
                  ) : (
                    <span className="tag mt-auto">
                      <Lock size={11} aria-hidden="true" />
                      Locked
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </main>
    </div>
  );
}

/* ── Small profile-fact tile used in the About strip ─────────── */
function ProfileFact({
  icon, label, value, sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="min-w-0">
      <div className="label flex items-center gap-1.5 mb-1">
        <span className="text-muted">{icon}</span>
        {label}
      </div>
      <div className="text-sm font-semibold tabular-nums text-ink truncate">
        {value}
      </div>
      {sub && (
        <div className="text-xs tabular-nums text-muted mt-0.5">
          {sub}
        </div>
      )}
    </div>
  );
}
