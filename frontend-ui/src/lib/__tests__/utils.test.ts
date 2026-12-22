import { describe, expect, it } from "vitest";
import {
  convertCurrency, formatCurrency, formatWinRate, setExchangeRates, signPrefix, signTone,
} from "@/lib/utils";

describe("formatWinRate", () => {
  it("says there is nothing to judge before the first sell", () => {
    expect(formatWinRate(null)).toBe("No sells yet");
    expect(formatWinRate(undefined, "—")).toBe("—");
  });

  it("shows a real rate, including zero", () => {
    expect(formatWinRate(0)).toBe("0%");
    expect(formatWinRate(62.5)).toBe("62.5%");
  });
});

describe("signTone and signPrefix", () => {
  it("leave an exact zero neutral", () => {
    expect(signTone(0)).toBe("");
    expect(signPrefix(0)).toBe("");
  });

  it("mark gains and losses", () => {
    expect(signTone(12)).toBe("up");
    expect(signPrefix(12)).toBe("+");
    expect(signTone(-3)).toBe("down");
    expect(signPrefix(-3)).toBe("");
  });
});

describe("currency conversion", () => {
  it("uses the server's rates once they arrive", () => {
    setExchangeRates({ INR: 80, EUR: 0.8 });
    expect(convertCurrency(100, "USD", "INR")).toBeCloseTo(8000);
    expect(convertCurrency(8000, "INR", "EUR")).toBeCloseTo(80);
  });

  it("puts the minus sign before the currency symbol", () => {
    expect(formatCurrency(-4.32, false, { currency: "USD" })).toBe("-$4.32");
    expect(formatCurrency(-2500, true, { currency: "USD" })).toBe("-$3K");
  });

  it("formats in the requested currency without converting by default", () => {
    expect(formatCurrency(1234.5, false, { currency: "USD" })).toBe("$1,234.50");
  });
});
