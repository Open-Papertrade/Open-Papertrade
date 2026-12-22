/**
 * Yearly Wrapped - Trading Year report card.
 * Shareable 1080px single-column layout.
 * Pure inline styles + explicit lineHeight on all text. Colours and faces are the app's tokens
 * (var(--color-*), var(--font-*)); modern-screenshot inlines computed styles, so they resolve in the export.
 */
import type { CSSProperties } from "react";
import { formatWinRate } from "@/lib/utils";

export interface WrappedReportProps {
  year: number;
  username: string;
  initials: string;
  avatarUrl?: string | null;
  memberSince: string;
  traderRank: string;
  totalTrades: number;
  totalProfit: string;
  totalProfitPositive: boolean;
  winRate: number | null;
  stocksTraded: number;
  bestTicker: string;
  bestTradeCount: number;
  bestProfit: string;
  bestReturn: string;
  dayStreak: number;
  volume: string;
  bestDay: string;
  onShare?: () => void;
}

const S = {
  body: "var(--font-body)",
  wordmark: "var(--font-outlier)",
  paper: "var(--color-paper)",
  card: "var(--color-paper-2)",
  cardRaised: "var(--color-paper-3)",
  cardBorder: "1px solid var(--color-rule)",
  radius: "var(--radius-card)",
  ring: "var(--color-rule-2)",
  ink: "var(--color-ink)",
  ink2: "var(--color-ink-2)",
  muted: "var(--color-muted)",
  accent: "var(--color-accent)",
  onAccent: "var(--color-accent-ink)",
  up: "var(--color-up)",
  down: "var(--color-down)",
} as const;

const figureStyle: CSSProperties = { fontWeight: 600, fontStretch: "112.5%" };

export default function WrappedReport({
  year, username, initials, avatarUrl, memberSince, traderRank,
  totalTrades, totalProfit, totalProfitPositive,
  winRate, stocksTraded, bestTicker, bestTradeCount, bestProfit, bestReturn,
  dayStreak, volume, bestDay, onShare,
}: WrappedReportProps) {
  return (
    <div style={{ position: "relative", overflow: "hidden", width: 1080, height: 1415, background: S.paper, fontFamily: S.body, fontVariantNumeric: "tabular-nums" }}>
      {/* Main content */}
      <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 40, padding: 56, width: 1080, height: 1350, boxSizing: "border-box" }}>
        {/* Top bar */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", height: 32 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, height: 22 }}>
            <img src="/logo.png" alt="" width={22} height={22} style={{ display: "block" }} />
            <span style={{ fontFamily: S.wordmark, fontSize: 14, fontWeight: 500, letterSpacing: "0.07em", color: S.ink, lineHeight: "22px" }}>OPEN</span>
            <span style={{ fontFamily: S.wordmark, fontSize: 14, fontWeight: 500, letterSpacing: "0.07em", color: S.accent, lineHeight: "22px" }}>PAPERTRADE</span>
          </div>
          <div style={{ borderRadius: 24, padding: "9px 18px", background: S.cardRaised, border: S.cardBorder }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: S.ink, lineHeight: "14px" }}>{year} Wrapped</span>
          </div>
        </div>

        {/* Profile */}
        <div style={{ display: "flex", alignItems: "center", gap: 32, width: "100%" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, width: 180, height: 180, borderRadius: 90, background: S.ring }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 168, height: 168, borderRadius: 84, background: S.cardRaised, overflow: "hidden" }}>
              {avatarUrl ? (
                <img src={avatarUrl} alt="" width={168} height={168} style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }} />
              ) : (
                <span style={{ fontSize: 56, ...figureStyle, color: S.ink2, lineHeight: "56px" }}>{initials}</span>
              )}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ fontSize: 28, fontWeight: 600, color: S.ink, lineHeight: "32px" }}>@{username}</span>
            <div style={{ display: "flex", alignItems: "center", gap: 20, height: 18 }}>
              <span style={{ fontSize: 14, color: S.muted, lineHeight: "18px" }}>Trading since {memberSince}</span>
              <span style={{ fontSize: 14, fontWeight: 500, color: S.ink2, lineHeight: "18px" }}>{traderRank}</span>
            </div>
          </div>
        </div>

        {/* Hero text */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16, width: "100%" }}>
          <span style={{ fontSize: 48, color: S.muted, lineHeight: "52px" }}>What a year,</span>
          <span style={{ fontSize: 72, ...figureStyle, color: S.ink, letterSpacing: -2, lineHeight: "76px" }}>Trader.</span>
        </div>

        {/* Stats */}
        <div style={{ display: "flex", flexDirection: "column", gap: 24, width: "100%", paddingTop: 32, paddingBottom: 32 }}>
          <div style={{ display: "flex", gap: 16, width: "100%" }}>
            <StatCard value={String(totalTrades)} label="Total Trades" />
            <StatCard value={totalProfit} label="Total Profit" valueColor={totalProfitPositive ? S.up : S.down} />
          </div>
          <div style={{ display: "flex", gap: 16, width: "100%" }}>
            <StatCard value={formatWinRate(winRate)} label="Win Rate" />
            <StatCard value={String(stocksTraded)} label="Stocks Traded" />
          </div>

          {/* Highlight */}
          <div style={{ display: "flex", alignItems: "center", gap: 24, width: "100%", borderRadius: S.radius, padding: 28, background: S.cardRaised, border: S.cardBorder, boxSizing: "border-box" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
              <span style={{ fontSize: 13, fontWeight: 500, color: S.muted, lineHeight: "16px" }}>Best performer</span>
              <span style={{ fontSize: 40, ...figureStyle, color: S.ink, lineHeight: "44px" }}>{bestTicker}</span>
              <div style={{ display: "flex", gap: 16 }}>
                <span style={{ fontSize: 13, color: S.muted, lineHeight: "16px" }}>{bestTradeCount} trades</span>
                <span style={{ fontSize: 13, color: S.muted, lineHeight: "16px" }}>{bestProfit} profit</span>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
              <span style={{ fontSize: 32, ...figureStyle, color: S.up, lineHeight: "36px" }}>{bestReturn}</span>
              <span style={{ fontSize: 12, color: S.muted, lineHeight: "16px" }}>annual return</span>
            </div>
          </div>

          {/* Mini stats */}
          <div style={{ display: "flex", gap: 12, width: "100%" }}>
            <MiniStat value={String(dayStreak)} label="Day Streak" />
            <MiniStat value={volume} label="Volume" />
            <MiniStat value={bestDay} label="Best Day" />
          </div>
        </div>

        {/* Footer */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 20, width: "100%" }}>
          <button type="button" onClick={onShare} style={{ display: "block", borderRadius: "var(--radius-control)", padding: "12px 24px", background: S.accent, border: "none", cursor: "pointer" }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: S.onAccent, lineHeight: "18px" }}>Share Your Wrapped</span>
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 20, height: 16 }}>
            <span style={{ fontSize: 13, fontWeight: 500, color: S.ink2, lineHeight: "16px" }}>#OpenPaperTrade</span>
            <span style={{ fontSize: 13, fontWeight: 500, color: S.ink2, lineHeight: "16px" }}>#{year}Wrapped</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, height: 16 }}>
            <img src="/logo.png" alt="" width={14} height={14} style={{ display: "block" }} />
            <span style={{ fontSize: 12, color: S.muted, lineHeight: "16px" }}>Open Papertrade</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ value, label, valueColor = S.ink }: { value: string; label: string; valueColor?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1, borderRadius: S.radius, padding: 28, background: S.card, border: S.cardBorder, boxSizing: "border-box" }}>
      <span style={{ fontSize: 52, ...figureStyle, color: valueColor, lineHeight: "56px" }}>{value}</span>
      <span style={{ fontSize: 14, color: S.muted, lineHeight: "18px" }}>{label}</span>
    </div>
  );
}

function MiniStat({ value, label, valueColor = S.ink }: { value: string; label: string; valueColor?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, flex: 1, borderRadius: S.radius, background: S.card, border: S.cardBorder, padding: "16px 20px", boxSizing: "border-box" }}>
      <span style={{ fontSize: 24, ...figureStyle, color: valueColor, lineHeight: "28px" }}>{value}</span>
      <span style={{ fontSize: 12, color: S.muted, lineHeight: "16px" }}>{label}</span>
    </div>
  );
}
