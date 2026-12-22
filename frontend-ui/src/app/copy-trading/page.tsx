"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Loader2,
  Users2,
  Rss,
  Copy,
  BarChart3,
  UserPlus,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import PageHeader from "@/components/PageHeader";
import SocialFeedCard, { type FeedItem } from "@/components/copy-trading/SocialFeedCard";
import CopyRelationshipCard, { type RelData } from "@/components/copy-trading/CopyRelationshipCard";
import { API_HOST, type TraderFollow } from "@/lib/api";

type Tab = "feed" | "copying" | "followers";

// GET /api/users/copy-trading/
interface CopyTradingDashboard {
  relationships: RelData[];
  following: TraderFollow[];
  followerCount: number;
  copierCount: number;
}

export default function CopyTradingPage() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("feed");
  const [loading, setLoading] = useState(true);
  const [dashboard, setDashboard] = useState<CopyTradingDashboard | null>(null);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  // The feed is fetched on mount, so it starts out loading (as `loading` does).
  const [feedLoading, setFeedLoading] = useState(true);
  // A failed load must not look like "you aren't copying anyone".
  const [loadError, setLoadError] = useState<string | null>(null);

  // State is only set in the promise callbacks, so the mount effect below never sets it synchronously.
  const fetchDashboard = useCallback(
    () =>
      fetch(`${API_HOST}/api/users/copy-trading/`, { credentials: "include" })
        .then(async (res) => {
          if (!res.ok) throw new Error(String(res.status));
          setDashboard(await res.json());
          setLoadError(null);
        })
        .catch(() => setLoadError("Your copy trading details didn't load, so the numbers below may be incomplete."))
        .finally(() => setLoading(false)),
    [],
  );

  // Re-fetch after a change, showing the loading state again meanwhile.
  const loadDashboard = useCallback(async () => {
    setLoading(true);
    await fetchDashboard();
  }, [fetchDashboard]);

  const loadFeed = useCallback(
    () =>
      fetch(`${API_HOST}/api/users/copy-trading/feed/`, { credentials: "include" })
        .then(async (res) => {
          if (!res.ok) throw new Error(String(res.status));
          const d: { feed: FeedItem[]; total: number } = await res.json();
          setFeed(d.feed || []);
        })
        .catch(() => setLoadError((prev) => prev ?? "The feed didn't load. Refresh the page to try again."))
        .finally(() => setFeedLoading(false)),
    [],
  );

  useEffect(() => {
    fetchDashboard();
    loadFeed();
  }, [fetchDashboard, loadFeed]);

  const handlePause = async (id: string) => {
    await fetch(`${API_HOST}/api/users/copy-trading/copy/${id}/`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      credentials: "include", body: JSON.stringify({ status: "PAUSED" }),
    });
    loadDashboard();
  };

  const handleResume = async (id: string) => {
    await fetch(`${API_HOST}/api/users/copy-trading/copy/${id}/`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      credentials: "include", body: JSON.stringify({ status: "ACTIVE" }),
    });
    loadDashboard();
  };

  const handleStop = async (id: string) => {
    await fetch(`${API_HOST}/api/users/copy-trading/stop/${id}/`, {
      method: "DELETE", credentials: "include",
    });
    loadDashboard();
  };

  if (loading) {
    return (
      <div className="app-shell">
        <Sidebar />
        <main className="app-main items-center justify-center">
          <Loader2 size={28} role="img" aria-label="Loading copy trading" className="animate-spin text-accent" />
        </main>
      </div>
    );
  }

  const relationships = dashboard?.relationships || [];
  const following = dashboard?.following || [];
  const followerCount = dashboard?.followerCount || 0;
  const copierCount = dashboard?.copierCount || 0;

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        <PageHeader
          title="Copy Trading"
          subtitle="Follow top traders and automatically mirror their trades"
        />

        {loadError && (
          <div role="alert" className="notice notice-error">
            <span className="flex-1">{loadError}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { loadDashboard(); loadFeed(); }}>
              Try again
            </button>
          </div>
        )}

        {/* Quick Stats: one strip, four figures */}
        <div className="stat-strip">
          <StatCard label="Following" value={String(following.length)} />
          <StatCard label="Active Copies" value={String(relationships.filter((r) => r.status === "ACTIVE").length)} />
          <StatCard label="Your Followers" value={String(followerCount)} />
          <StatCard label="Copying You" value={String(copierCount)} />
        </div>

        {/* Tabs */}
        <div className="tabs" role="tablist" aria-label="Copy trading views">
          {([
            { key: "feed", label: "Social Feed", icon: <Rss size={14} aria-hidden="true" /> },
            { key: "copying", label: `Copying (${relationships.length})`, icon: <Copy size={14} aria-hidden="true" /> },
            { key: "followers", label: "Followers", icon: <Users2 size={14} aria-hidden="true" /> },
          ] as { key: Tab; label: string; icon: React.ReactNode }[]).map((t) => (
            <button
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`tab ${tab === t.key ? "is-active" : ""}`}
            >
              {t.icon}
              <span className="tabular-nums">{t.label}</span>
            </button>
          ))}
        </div>

        {/* Feed Tab */}
        {tab === "feed" && (
          <div className="space-y-4">
            {following.length === 0 ? (
              <EmptyState
                icon={<UserPlus size={28} aria-hidden="true" />}
                title="Follow traders to see their activity"
                subtitle="Visit the leaderboard or a trader's profile to follow them."
                action={() => router.push("/leaderboard")}
                actionText="Browse Leaderboard"
              />
            ) : feed.length === 0 ? (
              <EmptyState
                icon={<Rss size={28} aria-hidden="true" />}
                title="No activity yet"
                subtitle="Trades from traders you follow will appear here (respecting the delay you configured)."
              />
            ) : (
              <div className="panel overflow-hidden">
                {feed.map((item) => (
                  <SocialFeedCard key={item.id} item={item} />
                ))}
              </div>
            )}
          </div>
        )}

        {/* Copying Tab */}
        {tab === "copying" && (
          <div className="space-y-4">
            {relationships.length === 0 ? (
              <EmptyState
                icon={<Copy size={28} aria-hidden="true" />}
                title="Not copying anyone yet"
                subtitle="Find a top trader and click 'Copy' to automatically mirror their trades."
                action={() => router.push("/leaderboard")}
                actionText="Find Traders"
              />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {relationships.map((r) => (
                  <CopyRelationshipCard
                    key={r.id}
                    relationship={r}
                    onPause={handlePause}
                    onResume={handleResume}
                    onStop={handleStop}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* Followers Tab */}
        {tab === "followers" && (
          <div className="space-y-4">
            {followerCount === 0 ? (
              <EmptyState
                icon={<Users2 size={28} aria-hidden="true" />}
                title="No followers yet"
                subtitle="Trade consistently and climb the leaderboard to attract followers."
              />
            ) : (
              <div className="panel p-5">
                <p className="text-sm text-ink-2">
                  <span className="tabular-nums font-semibold text-ink">{followerCount}</span> trader(s) following your activity
                  {copierCount > 0 && (
                    <>, <span className="tabular-nums font-semibold text-ink">{copierCount}</span> actively copying your trades</>
                  )}
                </p>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <span className="figure-lg">{value}</span>
    </div>
  );
}

function EmptyState({
  icon,
  title,
  subtitle,
  action,
  actionText,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  action?: () => void;
  actionText?: string;
}) {
  return (
    <div className="panel empty py-16">
      <div className="text-muted mb-1">{icon}</div>
      <p className="empty-title">{title}</p>
      <p className="text-xs text-muted max-w-md">{subtitle}</p>
      {action && actionText && (
        <button
          type="button"
          onClick={action}
          className="btn btn-secondary btn-sm mt-3"
        >
          {actionText}
        </button>
      )}
    </div>
  );
}
