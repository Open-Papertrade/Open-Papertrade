/**
 * Weekly Report - Shareable card.
 * Two-panel layout (accent left + paper right), 1080x1080.
 * Pure inline styles + explicit lineHeight on all text. Colours and faces are the app's tokens
 * (var(--color-*), var(--font-*)); modern-screenshot inlines computed styles, so they resolve in the export.
 */
import type { CSSProperties } from "react";
import { Target } from "lucide-react";
import { formatWinRate } from "@/lib/utils";

export interface DailyBar {
  label: string;
  value: number;
  highlight?: boolean;
}

export interface WeeklyReportProps {
  dateRange: string;
  username: string;
  initials: string;
  avatarUrl?: string | null;
  memberSince: string;
  rank: string;
  totalReturn: string;
  totalReturnPositive: boolean;
  returnChange: string;
  winRate: number | null;
  winRateDetail: string;
  bestTicker: string;
  bestName: string;
  bestProfit: string;
  bestPercent: string;
  trades: number;
  volume: string;
  streak: string;
  streakPositive: boolean;
  dailyBars: DailyBar[];
  dailyChangePercent: string;
  generatedDate: string;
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

export default function WeeklyReport({
  dateRange, username, initials, avatarUrl, memberSince, rank,
  totalReturn, totalReturnPositive, returnChange,
  winRate, winRateDetail, bestTicker, bestName, bestProfit, bestPercent,
  trades, volume, streak, streakPositive,
  dailyBars, dailyChangePercent, generatedDate, onShare,
}: WeeklyReportProps) {
  const maxBar = Math.max(...dailyBars.map((b) => Math.abs(b.value)), 1);

  return (
    <div style={{ display: "flex", width: 1080, height: 1080, background: S.paper, fontFamily: S.body, fontVariantNumeric: "tabular-nums" }}>
      {/* Left panel */}
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", flexShrink: 0, width: 460, height: "100%", background: S.accent, padding: 48, boxSizing: "border-box" }}>
        {/* Top */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, height: 20 }}>
            <img src="/logo.png" alt="" width={20} height={20} style={{ display: "block" }} />
            <span style={{ fontFamily: S.wordmark, fontSize: 13, fontWeight: 500, letterSpacing: "0.07em", color: S.onAccent, lineHeight: "20px" }}>OPEN</span>
            <span style={{ fontFamily: S.wordmark, fontSize: 13, fontWeight: 500, letterSpacing: "0.07em", color: S.onAccent, lineHeight: "20px" }}>PAPERTRADE</span>
          </div>
          <div style={{ display: "inline-block", alignSelf: "flex-start", borderRadius: 20, padding: "8px 16px", background: onAccentTint(12) }}>
            <span style={{ fontSize: 12, fontWeight: 500, color: S.onAccent, lineHeight: "14px" }}>{dateRange}</span>
          </div>
        </div>

        {/* Hero */}
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ fontSize: 72, fontWeight: 600, fontStretch: "112.5%", color: S.onAccent, lineHeight: "66px", letterSpacing: -3 }}>
            Your<br />Weekly<br />Wins.
          </div>
          <p style={{ fontSize: 14, color: onAccentTint(80), lineHeight: "22px", maxWidth: 320, margin: 0 }}>
            Another week of smart trading decisions and portfolio growth.
          </p>
        </div>

        {/* User card */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, borderRadius: S.radius, padding: 20, background: onAccentTint(8) }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, width: 64, height: 64, borderRadius: 32, background: S.onAccent, border: `3px solid ${onAccentTint(20)}`, boxSizing: "border-box", overflow: "hidden" }}>
              {avatarUrl ? (
                <img src={avatarUrl} alt="" width={64} height={64} style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }} />
              ) : (
                <span style={{ fontSize: 22, fontWeight: 600, color: S.accent, lineHeight: "22px" }}>{initials}</span>
              )}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 0 }}>
              <span style={{ fontSize: 18, fontWeight: 600, color: S.onAccent, lineHeight: "22px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>@{username}</span>
              <span style={{ fontSize: 12, color: onAccentTint(75), lineHeight: "16px" }}>Paper Trader since {memberSince}</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: S.onAccent, lineHeight: "18px" }}>{rank}</span>
              <span style={{ fontSize: 12, color: onAccentTint(75), lineHeight: "16px" }}>this week</span>
            </div>
          </div>
          <span style={{ fontSize: 12, fontWeight: 500, color: onAccentTint(75), lineHeight: "16px" }}>#OpenPaperTrade</span>
        </div>
      </div>

      {/* Right panel */}
      <div style={{ display: "flex", flexDirection: "column", gap: 24, flex: 1, background: S.paper, padding: 48, boxSizing: "border-box" }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", height: 40 }}>
          <span style={{ fontSize: 16, fontWeight: 600, color: S.ink, lineHeight: "40px" }}>This week&apos;s numbers</span>
          <button type="button" onClick={onShare} style={{ display: "block", minHeight: 32, borderRadius: "var(--radius-control)", background: "transparent", padding: "0 14px", border: "1px solid var(--color-rule-2)", cursor: "pointer" }}>
            <span style={{ fontSize: 12, color: S.ink, fontWeight: 600, lineHeight: "16px" }}>Share</span>
          </button>
        </div>

        {/* Stats row 1 */}
        <div style={{ display: "flex", gap: 16, width: "100%" }}>
          <RightStatCard label="Total return" value={totalReturn} valueColor={totalReturnPositive ? S.up : S.down} detail={returnChange} detailColor={S.muted} />
          <RightStatCard label="Win rate" value={formatWinRate(winRate)} detail={winRateDetail} detailIcon="target" />
        </div>

        {/* Best trade */}
        <div style={{ display: "flex", alignItems: "center", gap: 20, width: "100%", borderRadius: S.radius, padding: 24, background: S.cardRaised, border: S.cardBorder, boxSizing: "border-box" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
            <span style={labelStyle}>Best trade this week</span>
            <span style={{ fontSize: 36, fontWeight: 600, fontStretch: "112.5%", color: S.ink, lineHeight: "40px" }}>{bestTicker}</span>
            <span style={{ fontSize: 12, color: S.muted, lineHeight: "16px" }}>{bestName}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
            <span style={{ fontSize: 24, fontWeight: 600, color: S.up, lineHeight: "28px" }}>{bestProfit}</span>
            <span style={{ fontSize: 13, color: S.up, lineHeight: "16px" }}>{bestPercent}</span>
          </div>
        </div>

        {/* Stats row 2 */}
        <div style={{ display: "flex", gap: 16, width: "100%" }}>
          <SmallStat label="Trades" value={String(trades)} />
          <SmallStat label="Volume" value={volume} />
          <SmallStat label="Streak" value={streak} valueColor={streakPositive ? S.up : S.ink} />
        </div>

        {/* Chart */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16, flex: 1, width: "100%", borderRadius: S.radius, background: S.card, padding: 24, border: S.cardBorder, boxSizing: "border-box" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", height: 16 }}>
            <span style={labelStyle}>Daily performance</span>
            <span style={{ fontSize: 13, fontWeight: 600, color: S.up, lineHeight: "16px" }}>{dailyChangePercent}</span>
          </div>
          <div
            role="img"
            aria-label={`Daily profit and loss: ${dailyBars.map((b) => `${b.label} ${b.value}`).join(", ")}`}
            style={{ display: "flex", alignItems: "flex-end", gap: 8, flex: 1, width: "100%" }}
          >
            {dailyBars.map((bar, i) => {
              const pct = (Math.abs(bar.value) / maxBar) * 100;
              const bg = bar.value < 0 ? S.down : bar.highlight ? S.accent : S.bar;
              return <div key={i} style={{ flex: 1, height: `${Math.max(pct, 5)}%`, background: bg, borderRadius: "4px 4px 0 0" }} />;
            })}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", width: "100%" }}>
            {dailyBars.map((bar, i) => (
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
          <span style={{ fontSize: 12, color: S.muted, lineHeight: "16px" }}>Generated {generatedDate}</span>
        </div>
      </div>
    </div>
  );
}

function RightStatCard({ label, value, valueColor = S.ink, detail, detailColor = S.muted, detailIcon }: {
  label: string; value: string; valueColor?: string; detail: string; detailColor?: string; detailIcon?: string;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, flex: 1, borderRadius: S.radius, background: S.card, padding: 24, border: S.cardBorder, boxSizing: "border-box" }}>
      <span style={labelStyle}>{label}</span>
      <span style={{ fontSize: 32, fontWeight: 600, fontStretch: "112.5%", color: valueColor, lineHeight: "36px" }}>{value}</span>
      <div style={{ display: "flex", alignItems: "center", gap: 6, height: 16 }}>
        {detailIcon === "target" && <Target size={14} aria-hidden="true" style={{ color: S.muted, flexShrink: 0 }} />}
        <span style={{ fontSize: 12, color: detailColor, lineHeight: "16px" }}>{detail}</span>
      </div>
    </div>
  );
}

function SmallStat({ label, value, valueColor = S.ink }: { label: string; value: string; valueColor?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1, borderRadius: S.radius, background: S.card, padding: 24, border: S.cardBorder, boxSizing: "border-box" }}>
      <span style={labelStyle}>{label}</span>
      <span style={{ fontSize: 28, fontWeight: 600, fontStretch: "112.5%", color: valueColor, lineHeight: "32px" }}>{value}</span>
    </div>
  );
}
