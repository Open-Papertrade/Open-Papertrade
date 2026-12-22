/**
 * Today's gain on a position, counting only what happened today.
 *
 * A quote's change is measured from the previous close. That is right for shares held
 * overnight, but a share bought an hour ago didn't earn the morning's move: it is counted
 * from its buy price. Shares sold today count up to their sale price. This is how brokers
 * report "today's P/L".
 */
import { isCryptoSymbol, MARKET_SCHEDULES } from "@/lib/utils";

export interface DayTrade {
  symbol: string;
  type: "BUY" | "SELL";
  shares: number;
  /** In the stock's own currency, like the position's price. */
  price: number;
  date: Date;
}

export interface DayPosition {
  symbol: string;
  shares: number;
  price: number;
  /** The quote's change from the previous close, per share. */
  change: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function partsIn(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    weekday: get("weekday"),
  };
}

function shiftDate(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function scheduleFor(symbol: string) {
  const s = symbol.toUpperCase();
  return s.endsWith(".NS") || s.endsWith(".BO") ? MARKET_SCHEDULES.IN : MARKET_SCHEDULES.US;
}

/**
 * The date of the trading session a quote's change refers to, in the exchange's time zone.
 * Before the open, and at weekends, that is the previous weekday. Crypto trades all day,
 * and its change runs from midnight UTC. Exchange holidays are not known here.
 */
export function sessionDate(symbol: string, now: Date): string {
  if (isCryptoSymbol(symbol)) return now.toISOString().slice(0, 10);
  const sched = scheduleFor(symbol);
  const p = partsIn(now, sched.timezone);
  let date = p.date;
  let weekday = p.weekday;
  const beforeOpen = p.hour * 60 + p.minute < sched.openHour * 60 + sched.openMinute;
  if (beforeOpen && weekday !== "Sat" && weekday !== "Sun") {
    date = shiftDate(date, -1);
    weekday = { Mon: "Sun", Tue: "Mon", Wed: "Tue", Thu: "Wed", Fri: "Thu" }[weekday] ?? weekday;
  }
  if (weekday === "Sat") date = shiftDate(date, -1);
  if (weekday === "Sun") date = shiftDate(date, -2);
  return date;
}

/** Whether a trade happened in the session the quote's change refers to. */
export function inCurrentSession(trade: DayTrade, now: Date): boolean {
  const session = sessionDate(trade.symbol, now);
  const tradeDate = isCryptoSymbol(trade.symbol)
    ? trade.date.toISOString().slice(0, 10)
    : partsIn(trade.date, scheduleFor(trade.symbol).timezone).date;
  return tradeDate === session;
}

/**
 * Today's gain on a position in the stock's currency, and the money it was measured on
 * (shares held since yesterday at yesterday's close, plus what today's buys cost).
 */
export function todaysChange(position: DayPosition, trades: DayTrade[], now: Date): { amount: number; base: number } {
  const prevClose = position.price - position.change;
  let bought = 0, boughtCost = 0, sold = 0, soldProceeds = 0;
  for (const t of trades) {
    if (t.symbol !== position.symbol || !inCurrentSession(t, now)) continue;
    if (t.type === "BUY") { bought += t.shares; boughtCost += t.shares * t.price; }
    else { sold += t.shares; soldProceeds += t.shares * t.price; }
  }
  const heldSinceYesterday = Math.max(0, position.shares - bought + sold);
  const base = heldSinceYesterday * prevClose + boughtCost;
  const amount = position.shares * position.price - heldSinceYesterday * prevClose - boughtCost + soldProceeds;
  return { amount, base };
}
