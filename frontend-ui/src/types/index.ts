export interface Stock {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  currency?: string;  // Currency the price is in (e.g., "USD", "INR")
}

export interface Holding {
  symbol: string;
  name: string;
  shares: number;
  avgCost: number;
  currentPrice: number;
  currency?: string;  // Currency the prices are in
  change?: number;  // Daily price change
  changePercent?: number;  // Daily price change percent
}

export interface Transaction {
  id: string;
  date: Date;
  type: "BUY" | "SELL";
  symbol: string;
  shares: number;
  price: number;
  total: number;
  currency: string;  // the currency price and total are in (the stock's own)
  // What the account paid or received, in the account's currency at the time.
  // Missing on trades made before currency conversion existed.
  settledAmount?: number | null;
  settledCurrency?: string | null;
}

export interface WatchlistItem {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  starred: boolean;
  currency?: string;  // Currency the price is in
}

export interface PriceAlert {
  id: string;
  symbol: string;
  condition: "above" | "below";
  targetPrice: number;
  currentPrice: number;
  enabled: boolean;
}

export interface Order {
  id: string;
  type: "BUY" | "SELL";
  orderType: "MARKET" | "LIMIT";
  symbol: string;
  name: string;
  shares: number;
  price: number;
  currency: string;
  status: "PENDING" | "FILLED" | "CANCELLED" | "EXPIRED";
  createdAt: string;
  filledAt: string | null;
  expiresAt: string | null;
  /** Buying power set aside for a pending BUY, in the account's currency. */
  reservedAmount?: number | null;
}

export interface User {
  name: string;
  username: string;
  email: string;
  initials: string;
  avatarUrl: string | null;
  buyingPower: number;
  xp: number;
  level: number;
  rank: string;
}
