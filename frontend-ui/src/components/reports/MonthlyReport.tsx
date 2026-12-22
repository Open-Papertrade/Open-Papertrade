/**
 * Monthly Report - Shareable card.
 * Two-panel layout (accent left + paper right), 1080x1080.
 * Pure inline styles + explicit lineHeight on all text. Colours and faces are the app's tokens
 * (var(--color-*), var(--font-*)); modern-screenshot inlines computed styles, so they resolve in the export.
 */
import type { CSSProperties } from "react";
import { formatWinRate } from "@/lib/utils";

export interface WeekBar {
  label: string;
  value: number;
  highlight?: boolean;
}

export interface MonthlyReportProps {
  month: string;
  username: string;
  initials?: string;
  avatarUrl?: string | null;
  memberSince: string;
  totalTrades: number;
  uniqueStocks: number;
  totalPL: string;
  totalPLPositive: boolean;
  volume: string;
  bestTicker: string;
  bestName: string;
  bestProfit: string;
  bestPercent: string;
  winRate: number | null;
  streak: string;
  streakPositive: boolean;
  stocks: number;
  growthPercent: string;
  growthPositive: boolean;
  weekBars: WeekBar[];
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
  ink: "var(--color-ink)",
  muted: "var(--color-muted)",
  bar: "var(--color-rule-2)",
  accent: "var(--color-accent)",
  onAccent: "var(--color-accent-ink)",
  up: "var(--color-up)",
  down: "var(--color-down)",
} as const;

/** The accent panel's ink at a given strength, for quiet text and fills on the accent. */
const onAccentTint = (pct: number) => `color-mix(in oklab, var(--color-accent-ink) ${pct}%, transparent)`;

const labelStyle: CSSProperties = { fontSize: 12, fontWeight: 500, color: S.muted, lineHeight: "16px" };
const cardStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 12, flex: 1, borderRadius: S.radius, background: S.card, padding: 24, border: S.cardBorder, boxSizing: "border-box" };

export default function MonthlyReport({
  month, username, initials, avatarUrl, memberSince, totalTrades, uniqueStocks,
  totalPL, totalPLPositive, volume, bestTicker, bestName, bestProfit, bestPercent,
  winRate, streak, streakPositive, stocks, growthPercent, growthPositive,
  weekBars, onShare,
}: MonthlyReportProps) {
  const maxBar = Math.max(...weekBars.map((b) => Math.abs(b.value)), 1);

  return (
    <div style={{ display: "flex", width: 1080, height: 1080, background: S.paper, fontFamily: S.body, fontVariantNumeric: "tabular-nums" }}>
      {/* Left panel */}
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", flexShrink: 0, width: 480, height: "100%", background: S.accent, padding: 48, boxSizing: "border-box" }}>
        {/* Header */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, height: 20 }}>
            <img src="/logo.png" alt="" width={20} height={20} style={{ display: "block" }} />
            <span style={{ fontFamily: S.wordmark, fontSize: 14, fontWeight: 500, letterSpacing: "0.07em", color: S.onAccent, lineHeight: "20px" }}>OPEN</span>
            <span style={{ fontFamily: S.wordmark, fontSize: 14, fontWeight: 500, letterSpacing: "0.07em", color: S.onAccent, lineHeight: "20px" }}>PAPERTRADE</span>
          </div>
          <div style={{ display: "inline-block", alignSelf: "flex-start", borderRadius: 20, padding: "8px 16px", background: onAccentTint(12) }}>
            <span style={{ fontSize: 12, fontWeight: 500, color: S.onAccent, lineHeight: "14px" }}>{month}</span>
          </div>
        </div>

        {/* Hero */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ fontSize: 72, fontWeight: 600, fontStretch: "112.5%", color: S.onAccent, lineHeight: "68px", letterSpacing: -2 }}>
            Month<br />In<br />Review
          </div>
          <p style={{ fontSize: 14, color: onAccentTint(80), lineHeight: "22px", maxWidth: 320, margin: 0 }}>
            You crushed it this month with {totalTrades} trades across {uniqueStocks} different stocks.
          </p>
        </div>

        {/* Footer */}
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {avatarUrl ? (
            <div style={{ width: 40, height: 40, borderRadius: 20, overflow: "hidden", flexShrink: 0, border: `2px solid ${onAccentTint(12)}`, boxSizing: "border-box" }}>
              <img src={avatarUrl} alt="" width={40} height={40} style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }} />
            </div>
          ) : initials ? (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 40, height: 40, borderRadius: 20, background: S.onAccent, flexShrink: 0, border: `2px solid ${onAccentTint(12)}`, boxSizing: "border-box" }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: S.accent }}>{initials}</span>
            </div>
          ) : null}
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 18, fontWeight: 600, color: S.onAccent, lineHeight: "22px" }}>@{username}</span>
            <span style={{ fontSize: 12, color: onAccentTint(75), lineHeight: "16px" }}>Trading since {memberSince}</span>
          </div>
        </div>
      </div>

      {/* Right panel */}
      <div style={{ display: "flex", flexDirection: "column", gap: 24, flex: 1, background: S.paper, padding: 48, boxSizing: "border-box" }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", height: 40 }}>
          <span style={{ fontSize: 16, fontWeight: 600, color: S.ink, lineHeight: "40px" }}>Your numbers</span>
          <button type="button" onClick={onShare} style={{ display: "block", minHeight: 32, borderRadius: "var(--radius-control)", background: "transparent", padding: "0 14px", border: "1px solid var(--color-rule-2)", cursor: "pointer" }}>
            <span style={{ fontSize: 12, color: S.ink, fontWeight: 600, lineHeight: "16px" }}>Share</span>
          </button>
        </div>

        {/* Stats row 1 */}
        <div style={{ display: "flex", gap: 16, width: "100%" }}>
          <div style={cardStyle}>
            <span style={labelStyle}>Total P&amp;L</span>
            <span style={{ fontSize: 32, fontWeight: 600, fontStretch: "112.5%", color: totalPLPositive ? S.up : S.down, lineHeight: "36px" }}>{totalPL}</span>
          </div>
          <div style={cardStyle}>
            <span style={labelStyle}>Volume</span>
            <span style={{ fontSize: 32, fontWeight: 600, fontStretch: "112.5%", color: S.ink, lineHeight: "36px" }}>{volume}</span>
          </div>
        </div>

        {/* Best performer */}
        <div style={{ display: "flex", alignItems: "center", gap: 24, width: "100%", borderRadius: S.radius, padding: 24, background: S.cardRaised, border: S.cardBorder, boxSizing: "border-box" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
            <span style={labelStyle}>Best performer</span>
            <span style={{ fontSize: 40, fontWeight: 600, fontStretch: "112.5%", color: S.ink, lineHeight: "44px" }}>{bestTicker}</span>
            <span style={{ fontSize: 13, color: S.muted, lineHeight: "16px" }}>{bestName}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
            <span style={{ fontSize: 24, fontWeight: 600, color: S.up, lineHeight: "28px" }}>{bestProfit}</span>
            <span style={{ fontSize: 14, color: S.up, lineHeight: "18px" }}>{bestPercent}</span>
          </div>
        </div>

        {/* Stats row 2 */}
        <div style={{ display: "flex", gap: 16, width: "100%" }}>
          <MiniCard label="Win rate" value={formatWinRate(winRate)} />
          <MiniCard label="Streak" value={streak} valueColor={streakPositive ? S.up : S.ink} />
          <MiniCard label="Stocks" value={String(stocks)} />
        </div>

        {/* Growth chart */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20, flex: 1, width: "100%", borderRadius: S.radius, background: S.card, padding: 24, border: S.cardBorder, boxSizing: "border-box" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", height: 16 }}>
            <span style={labelStyle}>Monthly growth</span>
            <span style={{ fontSize: 14, fontWeight: 600, color: growthPositive ? S.up : S.down, lineHeight: "16px" }}>{growthPercent}</span>
          </div>
          <div
            role="img"
            aria-label={`Weekly profit and loss: ${weekBars.map((b) => `${b.label} ${b.value}`).join(", ")}`}
            style={{ display: "flex", alignItems: "flex-end", gap: 6, flex: 1, width: "100%" }}
          >
            {weekBars.map((bar, i) => {
              const pct = (Math.abs(bar.value) / maxBar) * 100;
              const bg = bar.value < 0 ? S.down : bar.highlight ? S.accent : S.bar;
              return <div key={i} style={{ flex: 1, height: `${Math.max(pct, 5)}%`, background: bg, borderRadius: "4px 4px 0 0" }} />;
            })}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", width: "100%" }}>
            {weekBars.map((bar, i) => (
              <span key={i} style={{ fontSize: 12, color: S.muted, lineHeight: "16px" }}>{bar.label}</span>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", height: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, height: 16 }}>
            <img src="/logo.png" alt="" width={14} height={14} style={{ display: "block" }} />
            <span style={{ fontSize: 12, color: S.muted, lineHeight: "16px" }}>Open Papertrade</span>
          </div>
          <span style={{ fontSize: 12, color: S.muted, lineHeight: "16px" }}>#OpenPaperTrade</span>
        </div>
      </div>
    </div>
  );
}

function MiniCard({ label, value, valueColor = S.ink }: { label: string; value: string; valueColor?: string }) {
  return (
    <div style={{ ...cardStyle, gap: 8 }}>
      <span style={labelStyle}>{label}</span>
      <span style={{ fontSize: 28, fontWeight: 600, fontStretch: "112.5%", color: valueColor, lineHeight: "32px" }}>{value}</span>
    </div>
  );
}
