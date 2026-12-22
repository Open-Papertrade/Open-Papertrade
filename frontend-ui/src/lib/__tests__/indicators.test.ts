import { describe, expect, it } from "vitest";
import { ema, rsi, sma, type Bar } from "@/lib/indicators";

const bars = (closes: number[]): Bar[] =>
  closes.map((close, i) => ({ time: i, open: close, high: close, low: close, close, volume: 0 }));

describe("moving averages", () => {
  it("sma averages each window and skips the warm-up", () => {
    const out = sma(bars([1, 2, 3, 4, 5]), 3);
    expect(out.map((p) => p.value)).toEqual([2, 3, 4]);
    expect(out[0].time).toBe(2);
  });

  it("ema starts from the sma and weights recent prices more", () => {
    const out = ema(bars([2, 4, 6, 8]), 3);
    expect(out[0].value).toBeCloseTo(4);
    expect(out[1].value).toBeCloseTo(6);   // 8 * 0.5 + 4 * 0.5
  });

  it("returns nothing when there are too few bars", () => {
    expect(sma(bars([1, 2]), 3)).toEqual([]);
  });
});

describe("rsi", () => {
  it("is 100 for a series that only rises", () => {
    const out = rsi(bars(Array.from({ length: 20 }, (_, i) => 100 + i)), 14);
    expect(out.every((p) => p.value === 100)).toBe(true);
  });

  it("stays between 0 and 100", () => {
    const closes = Array.from({ length: 60 }, (_, i) => 100 + 10 * Math.sin(i / 3));
    for (const p of rsi(bars(closes), 14)) {
      expect(p.value).toBeGreaterThanOrEqual(0);
      expect(p.value).toBeLessThanOrEqual(100);
    }
  });
});
