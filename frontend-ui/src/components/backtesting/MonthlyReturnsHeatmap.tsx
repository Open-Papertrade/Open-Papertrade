"use client";

import type { MonthlyReturn } from "@/types/backtesting";

interface Props {
  returns: MonthlyReturn[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// A data scale on the up/down tokens: the tint deepens with the size of the move and tops
// out at ±10%. 12% to 50% keeps ink text above 5:1 on the panel in both modes.
function getColor(value: number): string {
  if (value === 0) return "var(--color-paper-3)";
  const intensity = Math.min(Math.abs(value) / 10, 1);
  const pct = Math.round(12 + intensity * 38);
  return `color-mix(in oklab, var(${value > 0 ? "--color-up" : "--color-down"}) ${pct}%, transparent)`;
}

export default function MonthlyReturnsHeatmap({ returns }: Props) {
  if (returns.length === 0) return null;

  const years = [...new Set(returns.map((r) => r.year))].sort();

  // Build lookup
  const lookup: Record<string, number> = {};
  for (const r of returns) {
    lookup[`${r.year}-${r.month}`] = r.returnPercent;
  }

  // Yearly totals
  const yearTotals: Record<number, number> = {};
  for (const year of years) {
    yearTotals[year] = returns
      .filter((r) => r.year === year)
      .reduce((sum, r) => sum + r.returnPercent, 0);
  }

  return (
    // relative: keeps the visually hidden "No data" spans inside the scroller, so they cannot widen the page.
    <div className="relative overflow-x-auto">
      <table className="w-full text-xs tabular-nums">
        <thead>
          <tr>
            <th scope="col" className="px-2 py-1.5 text-left text-xs font-medium text-muted">
              Year
            </th>
            {MONTHS.map((m) => (
              <th
                key={m}
                scope="col"
                className="px-2 py-1.5 text-center text-xs font-medium text-muted"
              >
                {m}
              </th>
            ))}
            <th scope="col" className="px-2 py-1.5 text-center text-xs font-medium text-muted">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {years.map((year) => (
            <tr key={year}>
              <th scope="row" className="px-2 py-1 text-left font-medium text-ink-2">
                {year}
              </th>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => {
                const val = lookup[`${year}-${month}`];
                return (
                  <td key={month} className="px-0.5 py-0.5">
                    {val !== undefined ? (
                      <div
                        className="px-2 py-1.5 rounded-sm text-center text-ink whitespace-nowrap"
                        style={{ backgroundColor: getColor(val) }}
                      >
                        {val >= 0 ? "+" : ""}
                        {val.toFixed(1)}%
                      </div>
                    ) : (
                      <div className="px-2 py-1.5">
                        <span className="visually-hidden">No data</span>
                      </div>
                    )}
                  </td>
                );
              })}
              <td className="px-0.5 py-0.5">
                <div
                  className="px-2 py-1.5 rounded-sm text-center font-semibold text-ink whitespace-nowrap"
                  style={{ backgroundColor: getColor(yearTotals[year] / 2) }}
                >
                  {yearTotals[year] >= 0 ? "+" : ""}
                  {yearTotals[year].toFixed(1)}%
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
