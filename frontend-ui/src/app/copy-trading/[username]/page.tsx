"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useParams } from "next/navigation";
import {
  ArrowLeft,
  Loader2,
  UserPlus,
  UserMinus,
  Copy,
  Layers,
  CheckCircle,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import CopySetupModal from "@/components/copy-trading/CopySetupModal";
import type { RelData } from "@/components/copy-trading/CopyRelationshipCard";
import { API_HOST, type PublicProfile, type TraderFollow } from "@/lib/api";
import { formatCurrency, formatWinRate } from "@/lib/utils";

// An entry from GET /api/users/copy-trading/following/.
type FollowingEntry = TraderFollow & { copyRelationship: RelData | null };

export default function CopyTraderPage() {
  const router = useRouter();
  const params = useParams();
  const username = params.username as string;

  // Partial: the profile response is stored whatever its status, so fields may be missing.
  const [profile, setProfile] = useState<Partial<PublicProfile> | null>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [showModal, setShowModal] = useState<"copy" | "mirror" | null>(null);
  const [copyHistory, setCopyHistory] = useState<unknown[]>([]);
  const [existingRel, setExistingRel] = useState<RelData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!username) return;
    // The page remounts per trader (its route changes), so loadError starts out empty.

    // Load public profile
    fetch(`${API_HOST}/api/users/profile/${username}/public/`, { credentials: "include" })
      .then(async (r) => {
        if (r.status === 404) throw new Error(`No trader is called @${username}.`);
        if (!r.ok) throw new Error("This trader's profile didn't load. Try again in a moment.");
        return r.json();
      })
      .then((d) => setProfile(d))
      .catch((e: Error) => setLoadError(e.message || "This trader's profile didn't load."));

    // Check follow status
    fetch(`${API_HOST}/api/users/copy-trading/following/`, { credentials: "include" })
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((d) => {
        const follows: FollowingEntry[] = d.following || [];
        const f = follows.find((x) => x.leader?.username === username);
        if (f) {
          setIsFollowing(true);
          if (f.copyRelationship) setExistingRel(f.copyRelationship);
        }
      })
      .catch(() => setLoadError((prev) => prev ?? "Couldn't check whether you already follow or copy this trader."));
  }, [username]);

  const handleFollow = async () => {
    setFollowLoading(true);
    if (isFollowing) {
      await fetch(`${API_HOST}/api/users/copy-trading/follow/${username}/`, {
        method: "DELETE", credentials: "include",
      });
      setIsFollowing(false);
    } else {
      const res = await fetch(`${API_HOST}/api/users/copy-trading/follow/${username}/`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ feedDelay: "1H" }),
      });
      if (res.ok) setIsFollowing(true);
    }
    setFollowLoading(false);
  };

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="flex items-start gap-3 min-w-0">
            <button
              type="button"
              onClick={() => router.push("/copy-trading")}
              aria-label="Back to copy trading"
              title="Back to copy trading"
              className="btn btn-ghost btn-icon mt-0.5"
            >
              <ArrowLeft size={18} aria-hidden="true" />
            </button>
            <div className="flex flex-col gap-1 min-w-0">
              <h1 className="page-title">
                {profile?.name || username}
              </h1>
              <p className="page-sub">
                @{username}
                {profile?.isDemo && <span className="tag ml-2">Demo account</span>}
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleFollow}
              disabled={followLoading}
              className="btn btn-secondary"
            >
              {followLoading ? (
                <Loader2 size={15} aria-hidden="true" className="animate-spin" />
              ) : isFollowing ? (
                <UserMinus size={15} aria-hidden="true" />
              ) : (
                <UserPlus size={15} aria-hidden="true" />
              )}
              {isFollowing ? "Unfollow" : "Follow"}
            </button>

            {!existingRel && (
              <>
                <button
                  type="button"
                  onClick={() => setShowModal("copy")}
                  className="btn btn-primary"
                >
                  <Copy size={15} aria-hidden="true" /> Copy Trades
                </button>
                <button
                  type="button"
                  onClick={() => setShowModal("mirror")}
                  className="btn btn-secondary"
                >
                  <Layers size={15} aria-hidden="true" /> Mirror Portfolio
                </button>
              </>
            )}

            {existingRel && (
              <span className="tag tag-accent">
                <CheckCircle size={13} aria-hidden="true" /> Copying ({existingRel.status.charAt(0) + existingRel.status.slice(1).toLowerCase()})
              </span>
            )}
          </div>
        </header>

        {loadError && (
          <p role="alert" className="notice notice-error">
            {loadError}
          </p>
        )}

        {/* Profile Stats */}
        {profile && (
          <div className="stat-strip">
            <ProfileStat label="Total Trades" value={String(profile.totalTrades ?? 0)} />
            <ProfileStat label="Win Rate" value={formatWinRate(profile.winRate)} />
            <ProfileStat
              label="Return"
              value={`${(profile.portfolioReturn ?? 0) >= 0 ? "+" : ""}${(profile.portfolioReturn ?? 0).toFixed(1)}%`}
              positive={(profile.portfolioReturn ?? 0) >= 0}
            />
            <ProfileStat label="Holdings" value={String(profile.holdingsCount ?? 0)} />
            <ProfileStat label="Rank" value={profile.rank || "—"} />
          </div>
        )}

        {/* Existing copy relationship details */}
        {existingRel && (
          <section className="panel" aria-labelledby="copy-status-title">
            <div className="panel-head">
              <h2 id="copy-status-title" className="panel-title">
                Copy trading status
              </h2>
            </div>
            <div className="panel-body grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-4">
              <div className="flex flex-col gap-1">
                <span className="label">Status</span>
                <span>
                  <span className={`tag ${existingRel.status === "ACTIVE" ? "tag-accent" : "tag-warn"}`}>
                    {existingRel.status.charAt(0) + existingRel.status.slice(1).toLowerCase()}
                  </span>
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="label">Allocated</span>
                <span className="text-sm tabular-nums font-semibold text-ink">
                  {formatCurrency(existingRel.allocatedFunds ?? 0)}
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="label">Remaining</span>
                <span className="text-sm tabular-nums font-semibold text-ink-2">
                  {formatCurrency(existingRel.remainingFunds ?? 0)}
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="label">Delay</span>
                <span className="text-sm tabular-nums font-semibold text-ink">
                  {existingRel.tradeDelay === "NONE" ? "Instant" : existingRel.tradeDelay}
                </span>
              </div>
            </div>
          </section>
        )}

        {/* How it works */}
        {!existingRel && (
          <section className="panel" aria-labelledby="copy-how-title">
            <div className="panel-head">
              <h2 id="copy-how-title" className="panel-title">
                How Copy Trading Works
              </h2>
            </div>
            <ol className="panel-body grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-5">
              <Step num={1} title="Allocate Funds" desc="Set aside virtual capital for copy trading. This is reserved from your buying power." />
              <Step num={2} title="Auto-Copy Trades" desc="When this trader buys or sells, the same trade is proportionally executed in your account." />
              <Step num={3} title="Track Performance" desc="Monitor your copy P&L, compare against your manual trades, pause or stop anytime." />
            </ol>
          </section>
        )}

        {/* Modal */}
        {showModal && (
          <CopySetupModal
            username={username}
            displayName={profile?.name || username}
            mode={showModal}
            onClose={() => setShowModal(null)}
            onSuccess={() => {
              setShowModal(null);
              router.push("/copy-trading");
            }}
          />
        )}
      </main>
    </div>
  );
}

function ProfileStat({ label, value, positive }: { label: string; value: string; positive?: boolean }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <span className={`text-xl font-semibold tabular-nums ${
        positive === undefined ? "text-ink"
        : positive ? "up" : "down"
      }`}>
        {value}
      </span>
    </div>
  );
}

function Step({ num, title, desc }: { num: number; title: string; desc: string }) {
  return (
    <li className="flex flex-col gap-2">
      <span className="grid place-items-center w-7 h-7 rounded-full border border-rule-2 text-xs font-semibold tabular-nums text-ink-2" aria-hidden="true">
        {num}
      </span>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      <p className="text-xs text-muted max-w-[46ch]">{desc}</p>
    </li>
  );
}
