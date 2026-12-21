"use client";

export interface ScoreData {
  riskManagement: { score: number; reasons: string[] };
  timing: { score: number; reasons: string[] };
  discipline: { score: number; reasons: string[] };
  diversification: { score: number; reasons: string[] };
  performance: { score: number; reasons: string[] };
}

interface Props {
  scores: ScoreData;
  overall: number;
  grade: string;
}

// One shape, one colour: the user's scores in the accent, the grid in rule, labels in muted.
const LABELS: { key: keyof ScoreData; label: string }[] = [
  { key: "riskManagement", label: "Risk Mgmt" },
  { key: "timing", label: "Timing" },
  { key: "discipline", label: "Discipline" },
  { key: "diversification", label: "Diversity" },
  { key: "performance", label: "Performance" },
];

export default function ScoreRadar({ scores, overall, grade }: Props) {
  const cx = 140;
  const cy = 130;
  const maxR = 100;
  const n = LABELS.length;
  const angleStep = (2 * Math.PI) / n;
  const startAngle = -Math.PI / 2;

  const getPoint = (index: number, value: number) => {
    const angle = startAngle + index * angleStep;
    const r = (value / 100) * maxR;
    return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
  };

  // Score polygon
  const points = LABELS.map((l, i) => {
    const val = scores[l.key]?.score ?? 0;
    return getPoint(i, val);
  });
  const polygonPath = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ") + "Z";

  // Grid rings
  const rings = [20, 40, 60, 80, 100];

  const summary = LABELS.map((l) => `${l.label} ${scores[l.key]?.score ?? 0}`).join(", ");

  return (
    <div className="flex flex-col items-center gap-4">
      {/* Radar Chart: labels run past the left and right of the box into the panel's padding */}
      <svg
        width={280}
        height={270}
        viewBox="0 0 280 270"
        role="img"
        aria-label={`Trading score radar: grade ${grade}, ${overall} out of 100. ${summary}.`}
        className="max-w-full h-auto overflow-visible"
      >
        {/* Grid rings */}
        {rings.map((r) => (
          <polygon
            key={r}
            points={LABELS.map((_, i) => {
              const p = getPoint(i, r);
              return `${p.x},${p.y}`;
            }).join(" ")}
            fill="none"
            className="stroke-rule"
            strokeWidth={1}
          />
        ))}

        {/* Axis lines */}
        {LABELS.map((_, i) => {
          const p = getPoint(i, 100);
          return (
            <line
              key={i}
              x1={cx}
              y1={cy}
              x2={p.x}
              y2={p.y}
              className="stroke-rule"
              strokeWidth={1}
            />
          );
        })}

        {/* Score polygon */}
        <polygon
          points={polygonPath.replace(/[MLZ]/g, (m) => (m === "Z" ? "" : "")).trim().replace(/L/g, " ")}
          className="fill-accent/15 stroke-accent"
          strokeWidth={2}
          strokeLinejoin="round"
        />

        {/* Score dots */}
        {points.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={3.5}
            className="fill-accent stroke-paper-2"
            strokeWidth={2}
          />
        ))}

        {/* Labels */}
        {LABELS.map((l, i) => {
          const p = getPoint(i, 120);
          const val = scores[l.key]?.score ?? 0;
          return (
            <g key={i}>
              <text
                x={p.x}
                y={p.y}
                textAnchor="middle"
                dominantBaseline="central"
                className="fill-muted text-xs font-medium"
              >
                {l.label}
              </text>
              <text
                x={p.x}
                y={p.y + 14}
                textAnchor="middle"
                dominantBaseline="central"
                className="fill-ink text-xs font-semibold tabular-nums"
              >
                {val}
              </text>
            </g>
          );
        })}

        {/* Center grade */}
        <text
          x={cx}
          y={cy - 8}
          textAnchor="middle"
          dominantBaseline="central"
          className="fill-ink text-lg font-semibold"
        >
          {grade}
        </text>
        <text
          x={cx}
          y={cy + 12}
          textAnchor="middle"
          dominantBaseline="central"
          className="fill-muted text-xs tabular-nums"
        >
          {overall}/100
        </text>
      </svg>

      {/* Score breakdown */}
      <div className="w-full flex flex-col gap-3">
        {LABELS.map((l) => {
          const data = scores[l.key];
          const val = data?.score ?? 0;
          return (
            <div key={l.key} className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-muted">
                  {l.label}
                </span>
                <span className="text-xs font-semibold tabular-nums text-ink">
                  {val}
                </span>
              </div>
              <div className="h-1.5 bg-paper-3 rounded-full overflow-hidden" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${val}%` }}
                />
              </div>
              {data?.reasons?.length > 0 && (
                <p className="text-xs text-muted">
                  {data.reasons[0]}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
