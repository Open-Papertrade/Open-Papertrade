"use client";

import type { HistoryCoverage, TimeRange } from "@/lib/api";

const RANGE_TITLE: Partial<Record<TimeRange, string>> = { "1M": "1-month", "6M": "6-month", "1Y": "1-year", "5Y": "5-year" };
const RANGE_SPAN: Partial<Record<TimeRange, string>> = { "1M": "a month", "6M": "6 months", "1Y": "a year", "5Y": "5 years" };

/** "28 Oct 2026", reading a plain date as a local day. */
export function readableDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

/**
 * Shown instead of a chart whose range reaches back before the stock's first price, such as
 * the 5-year chart of a company that listed this year. Drawing the few bars there are across
 * the whole range would look like a long-term chart that doesn't exist.
 */
export default function RangeUnavailable({ symbol, range, coverage, onPickRange, onShowAnyway }: {
  symbol: string;
  range: TimeRange;
  coverage: HistoryCoverage;
  onPickRange: (range: TimeRange) => void;
  /** Draw the bars there are, from the first price onwards. */
  onShowAnyway: () => void;
}) {
  const since = coverage.firstDate ? readableDate(coverage.firstDate) : null;
  const longest = coverage.availableRanges?.filter((r) => r !== range).at(-1);
  return (
    <div role="status" className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 px-6 text-center bg-paper-2">
      <span className="text-sm font-semibold text-ink">
        No {RANGE_TITLE[range] ?? range} chart for {symbol}
      </span>
      <p className="text-sm text-muted max-w-sm">
        {since
          ? <>Its prices start on {since}, so there isn&apos;t {RANGE_SPAN[range] ?? "this much"} of history yet.</>
          : <>Its price history doesn&apos;t reach back {RANGE_SPAN[range] ?? "this far"}.</>}
      </p>
      <div className="flex flex-wrap justify-center gap-2 mt-1">
        {longest && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onPickRange(longest)}>
            Show {longest}
          </button>
        )}
        <button type="button" className="btn btn-secondary btn-sm" onClick={onShowAnyway}>
          {since ? `Show since ${since}` : "Show what there is"}
        </button>
      </div>
    </div>
  );
}
