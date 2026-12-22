"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Users,
  UserCheck,
  X,
  Loader2,
  TrendingUp,
  BarChart3,
  Target,
  Send,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import PageHeader from "@/components/PageHeader";
import { userAPI, API_HOST, type FriendInfo } from "@/lib/api";
import { usePortfolio } from "@/context/PortfolioContext";
import { formatCurrency, CURRENCY_SYMBOLS, formatWinRate } from "@/lib/utils";

// One row per person: avatar and name hold the first line; on a phone the rank, stats and
// actions wrap underneath instead of pushing the row sideways.
const ROW = "list-row flex-wrap gap-x-4 gap-y-2 px-5 py-3.5";
const NAME_LINK =
  "inline-block max-w-full truncate align-top text-sm font-medium text-ink rounded-sm hover:underline focus-visible:underline underline-offset-4";

export default function FriendsPage() {
  const [friends, setFriends] = useState<FriendInfo[]>([]);
  const [pendingIncoming, setPendingIncoming] = useState<FriendInfo[]>([]);
  const [pendingOutgoing, setPendingOutgoing] = useState<FriendInfo[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  // Transfer modal state
  const [transferTarget, setTransferTarget] = useState<FriendInfo | null>(null);
  const [transferAmount, setTransferAmount] = useState("");
  const [transferLoading, setTransferLoading] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [transferSuccess, setTransferSuccess] = useState<string | null>(null);

  const { buyingPower, refreshUserData } = usePortfolio();

  const fetchFriends = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await userAPI.getFriends();
      setFriends(data.friends);
      setPendingIncoming(data.pendingIncoming);
      setPendingOutgoing(data.pendingOutgoing);
    } catch (err) {
      console.error("Failed to fetch friends:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchFriends();
  }, [fetchFriends]);

  const handleAccept = async (friendshipId: string) => {
    setActionLoading(friendshipId);
    try {
      await userAPI.respondFriendRequest(friendshipId, "accept");
      await fetchFriends();
    } catch { /* ignore */ }
    setActionLoading(null);
  };

  const handleReject = async (friendshipId: string) => {
    setActionLoading(friendshipId);
    try {
      await userAPI.respondFriendRequest(friendshipId, "reject");
      setPendingIncoming((prev) => prev.filter((p) => p.friendshipId !== friendshipId));
    } catch { /* ignore */ }
    setActionLoading(null);
  };

  const handleCancel = async (friendshipId: string) => {
    setActionLoading(friendshipId);
    try {
      await userAPI.removeFriend(friendshipId);
      setPendingOutgoing((prev) => prev.filter((p) => p.friendshipId !== friendshipId));
    } catch { /* ignore */ }
    setActionLoading(null);
  };

  const handleRemove = async (friendshipId: string) => {
    setActionLoading(friendshipId);
    try {
      await userAPI.removeFriend(friendshipId);
      setFriends((prev) => prev.filter((f) => f.friendshipId !== friendshipId));
    } catch { /* ignore */ }
    setActionLoading(null);
  };

  const handleTransfer = async () => {
    if (!transferTarget) return;
    const amount = parseFloat(transferAmount);
    if (!amount || amount <= 0) {
      setTransferError("Please enter a valid amount");
      return;
    }
    setTransferLoading(true);
    setTransferError(null);
    try {
      const result = await userAPI.transferFunds(transferTarget.username, amount);
      const t = result.transfer;
      const senderSym = CURRENCY_SYMBOLS[t.senderCurrency] || t.senderCurrency;
      const recipientSym = CURRENCY_SYMBOLS[t.recipientCurrency] || t.recipientCurrency;
      setTransferSuccess(`Sent ${senderSym}${t.senderDisplayAmount.toFixed(2)}. ${transferTarget.name} received ${recipientSym}${t.recipientDisplayAmount.toFixed(2)}`);
      setTransferAmount("");
      refreshUserData();
      setTimeout(() => {
        setTransferTarget(null);
        setTransferSuccess(null);
      }, 2000);
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : "Transfer failed");
    } finally {
      setTransferLoading(false);
    }
  };

  const renderAvatar = (item: FriendInfo) =>
    item.avatarUrl ? (
      <img
        src={item.avatarUrl.startsWith("http") ? item.avatarUrl : `${API_HOST}${item.avatarUrl}`}
        alt={item.name}
        className="w-10 h-10 rounded-full object-cover shrink-0"
      />
    ) : (
      <span className="avatar w-10 h-10" aria-hidden="true">{item.initials}</span>
    );

  const renderName = (item: FriendInfo) => (
    <div className="flex-1 min-w-[10rem]">
      <Link href={`/trader/${item.username}`} className={NAME_LINK}>
        {item.name}
      </Link>
      <p className="text-xs text-muted truncate">@{item.username}</p>
    </div>
  );

  const renderRank = (item: FriendInfo) => (
    <span className="tag tabular-nums">
      Lv.{item.level} {item.rank}
    </span>
  );

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        <PageHeader
          title="Friends"
          subtitle="Manage your friends and compete together"
        />

        {isLoading && (
          <div className="flex items-center justify-center py-16" role="status" aria-label="Loading friends">
            <Loader2 aria-hidden="true" className="w-6 h-6 animate-spin motion-reduce:animate-none text-accent" />
          </div>
        )}

        {!isLoading && (
          <>
            {/* Pending Incoming */}
            {pendingIncoming.length > 0 && (
              <section className="panel" aria-labelledby="friends-incoming">
                <div className="panel-head justify-start gap-2 px-5">
                  <h2 id="friends-incoming" className="panel-title">
                    Friend Requests
                  </h2>
                  <span className="tag tabular-nums">{pendingIncoming.length}</span>
                </div>
                {pendingIncoming.map((item) => (
                  <div key={item.friendshipId} className={ROW}>
                    {renderAvatar(item)}
                    {renderName(item)}
                    {renderRank(item)}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleAccept(item.friendshipId)}
                        disabled={actionLoading === item.friendshipId}
                        className="btn btn-secondary btn-sm"
                      >
                        <UserCheck size={14} aria-hidden="true" />
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReject(item.friendshipId)}
                        disabled={actionLoading === item.friendshipId}
                        aria-label={`Decline friend request from ${item.name}`}
                        className="btn btn-ghost btn-icon hover:text-down"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </section>
            )}

            {/* Pending Outgoing */}
            {pendingOutgoing.length > 0 && (
              <section className="panel" aria-labelledby="friends-outgoing">
                <div className="panel-head justify-start gap-2 px-5">
                  <h2 id="friends-outgoing" className="panel-title">
                    Sent Requests
                  </h2>
                  <span className="tag tabular-nums">{pendingOutgoing.length}</span>
                </div>
                {pendingOutgoing.map((item) => (
                  <div key={item.friendshipId} className={ROW}>
                    {renderAvatar(item)}
                    {renderName(item)}
                    {renderRank(item)}
                    <button
                      type="button"
                      onClick={() => handleCancel(item.friendshipId)}
                      disabled={actionLoading === item.friendshipId}
                      className="btn btn-ghost btn-sm hover:text-down"
                    >
                      Cancel
                    </button>
                  </div>
                ))}
              </section>
            )}

            {/* Friends List */}
            <section className="panel" aria-labelledby="friends-list">
              <div className="panel-head justify-start gap-2 px-5">
                <h2 id="friends-list" className="panel-title">
                  Friends
                </h2>
                <span className="tag tabular-nums">{friends.length}</span>
              </div>

              {friends.length === 0 ? (
                <div className="empty">
                  <Users size={28} aria-hidden="true" className="text-muted mb-1" />
                  <span className="empty-title">No friends yet.</span>
                  <Link
                    href="/leaderboard"
                    className="text-sm font-medium text-accent rounded-sm hover:underline focus-visible:underline underline-offset-4"
                  >
                    Visit the leaderboard to find traders!
                  </Link>
                </div>
              ) : (
                friends.map((friend) => (
                  <div key={friend.friendshipId} className={ROW}>
                    {renderAvatar(friend)}
                    {renderName(friend)}
                    {renderRank(friend)}

                    {/* Stats */}
                    <div className="flex items-center gap-4 text-xs tabular-nums">
                      <span className="flex items-center gap-1.5" title="Portfolio Return">
                        <TrendingUp size={13} aria-hidden="true" className="text-muted" />
                        <span className={`font-medium ${(friend.portfolioReturn ?? 0) >= 0 ? "up" : "down"}`}>
                          {(friend.portfolioReturn ?? 0) >= 0 ? "+" : ""}{friend.portfolioReturn ?? 0}%
                        </span>
                      </span>
                      <span className="flex items-center gap-1.5 text-ink-2" title="Total Trades">
                        <BarChart3 size={13} aria-hidden="true" className="text-muted" />
                        {friend.totalTrades ?? 0}
                      </span>
                      <span className="flex items-center gap-1.5 text-ink-2" title="Win Rate">
                        <Target size={13} aria-hidden="true" className="text-muted" />
                        {formatWinRate(friend.winRate, "—")}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setTransferTarget(friend);
                          setTransferAmount("");
                          setTransferError(null);
                          setTransferSuccess(null);
                        }}
                        className="btn btn-secondary btn-sm"
                      >
                        <Send size={13} aria-hidden="true" />
                        Send Funds
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemove(friend.friendshipId)}
                        disabled={actionLoading === friend.friendshipId}
                        className="btn btn-ghost btn-sm hover:text-down"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))
              )}
            </section>
          </>
        )}
      </main>

      {/* Transfer Modal */}
      {transferTarget && (
        <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center">
          <div className="absolute inset-0 scrim" onClick={() => !transferLoading && setTransferTarget(null)} />
          {/* The hairline holds the edge over the scrim; no shadow here. */}
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="transfer-title"
            className="relative w-full max-w-sm mx-4 bg-paper-2 border border-rule-2 rounded-2xl"
          >
            <div className="flex items-center justify-between gap-3 pl-5 pr-3 py-3 border-b border-rule">
              <h3 id="transfer-title" className="text-lg font-semibold text-ink">Send Funds</h3>
              <button
                type="button"
                onClick={() => !transferLoading && setTransferTarget(null)}
                aria-label="Close"
                className="btn btn-ghost btn-icon"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="p-5 flex flex-col gap-4">
              {transferSuccess ? (
                <div className="notice notice-success" role="status">
                  <Send size={16} aria-hidden="true" className="text-success shrink-0 mt-0.5" />
                  <p className="font-medium tabular-nums">{transferSuccess}</p>
                </div>
              ) : (
                <>
                  <p className="text-sm text-muted">
                    Send funds to <span className="font-medium text-ink">{transferTarget.name}</span> (@{transferTarget.username})
                  </p>

                  <div className="well p-3 flex flex-col gap-1">
                    <span className="label">Your Balance</span>
                    <span className="tabular-nums text-lg font-semibold text-ink">
                      {formatCurrency(buyingPower, false, { convertFromUSD: false })}
                    </span>
                  </div>

                  <div>
                    <label htmlFor="transfer-amount" className="field-label">Amount</label>
                    <input
                      id="transfer-amount"
                      type="number"
                      value={transferAmount}
                      onChange={(e) => { setTransferAmount(e.target.value); setTransferError(null); }}
                      placeholder="0.00"
                      autoFocus
                      className="field tabular-nums"
                    />
                  </div>

                  {transferError && (
                    <div className="notice notice-error" role="alert">
                      {transferError}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleTransfer}
                    disabled={transferLoading || !transferAmount}
                    className="btn btn-primary btn-block"
                  >
                    {transferLoading ? (
                      <Loader2 size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                    ) : (
                      "Send Funds"
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
