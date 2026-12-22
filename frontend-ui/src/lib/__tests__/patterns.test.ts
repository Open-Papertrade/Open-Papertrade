import { describe, expect, it } from "vitest";
import { detectPatterns } from "@/lib/patterns";
import type { Bar } from "@/lib/indicators";

// Two peaks near 110 with a dip to 98 between them, on a base around 100.
function doubleTop(): Bar[] {
  const closes: number[] = [];
  for (let i = 0; i < 10; i++) closes.push(100 + i);          // up to 109
  closes.push(110);                                            // first top (index 10)
  for (let i = 0; i < 6; i++) closes.push(108 - i * 2);        // down to 98
  for (let i = 0; i < 6; i++) closes.push(100 + i * 2);        // back up to 110
  closes.push(110.5);                                          // second top
  for (let i = 0; i < 10; i++) closes.push(108 - i);           // fall away
  return closes.map((c, i) => ({ time: `2026-01-${String(i + 1).padStart(2, "0")}`, open: c, high: c, low: c, close: c, volume: 0 }));
}

describe("detectPatterns", () => {
  it("finds a double top and says what it measured instead of a score", () => {
    const patterns = detectPatterns(doubleTop());
    const top = patterns.find((p) => p.type === "double_top");
    expect(top).toBeDefined();
    expect(top!.fit).toMatch(/^Tops \d+\.\d% apart, with a \d+\.\d% dip between$/);
    expect(top!.fit).not.toMatch(/conf/i);
  });

  it("needs enough bars", () => {
    expect(detectPatterns(doubleTop().slice(0, 10))).toEqual([]);
  });
});
