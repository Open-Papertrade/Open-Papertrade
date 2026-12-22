import { describe, expect, it } from "vitest";
import { sessionDate, todaysChange, type DayTrade } from "@/lib/dayChange";

// Monday 21 Dec 2026, 11:00 in New York (16:00 UTC); 21:30 in India.
const MON_MIDDAY = new Date("2026-12-21T16:00:00Z");

const trade = (symbol: string, type: "BUY" | "SELL", shares: number, price: number, iso: string): DayTrade =>
  ({ symbol, type, shares, price, date: new Date(iso) });

describe("sessionDate", () => {
  it("is today once the exchange has opened", () => {
    expect(sessionDate("AAPL", MON_MIDDAY)).toBe("2026-12-21");
    expect(sessionDate("RELIANCE.NS", MON_MIDDAY)).toBe("2026-12-21");
  });

  it("is the previous weekday before the open and at weekends", () => {
    expect(sessionDate("AAPL", new Date("2026-12-21T13:00:00Z"))).toBe("2026-12-18"); // Mon 8:00 NY
    expect(sessionDate("AAPL", new Date("2026-12-19T18:00:00Z"))).toBe("2026-12-18"); // Saturday
    expect(sessionDate("AAPL", new Date("2026-12-20T18:00:00Z"))).toBe("2026-12-18"); // Sunday
  });

  it("follows UTC days for crypto", () => {
    expect(sessionDate("BTC-USD", new Date("2026-12-20T18:00:00Z"))).toBe("2026-12-20");
  });
});

describe("todaysChange", () => {
  const position = { symbol: "AAPL", shares: 10, price: 105, change: 5 }; // closed at 100 yesterday

  it("is the quote's change for shares held overnight", () => {
    expect(todaysChange(position, [], MON_MIDDAY)).toEqual({ amount: 50, base: 1000 });
  });

  it("counts shares bought today from their buy price", () => {
    const trades = [trade("AAPL", "BUY", 10, 104, "2026-12-21T15:00:00Z")];
    expect(todaysChange(position, trades, MON_MIDDAY)).toEqual({ amount: 10, base: 1040 });
  });

  it("mixes old and new shares", () => {
    const pos = { ...position, shares: 15 };
    const trades = [trade("AAPL", "BUY", 5, 103, "2026-12-21T15:00:00Z")];
    // 10 old shares gain 5 each, 5 new ones gain 2 each.
    expect(todaysChange(pos, trades, MON_MIDDAY).amount).toBeCloseTo(60);
  });

  it("counts shares sold today up to the sale", () => {
    const pos = { ...position, shares: 6 };
    const trades = [trade("AAPL", "SELL", 4, 102, "2026-12-21T15:30:00Z")];
    // 6 kept gain 5 each; 4 sold gained 2 each before the sale.
    expect(todaysChange(pos, trades, MON_MIDDAY).amount).toBeCloseTo(38);
  });

  it("ignores trades from earlier sessions and other symbols", () => {
    const trades = [
      trade("AAPL", "BUY", 10, 90, "2026-12-18T15:00:00Z"),
      trade("MSFT", "BUY", 10, 50, "2026-12-21T15:00:00Z"),
    ];
    expect(todaysChange(position, trades, MON_MIDDAY).amount).toBe(50);
  });
});
