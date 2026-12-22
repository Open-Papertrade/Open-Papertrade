"use client";

import { useState, useMemo, useEffect, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import {
  Search,
  ChevronDown,
  Minus,
  Plus,
  TrendingUp,
  TrendingDown,
  X,
  Loader2,
  ArrowUpRight,
  ArrowDownRight,
  Clock,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import PageHeader from "@/components/PageHeader";
import MetricCard from "@/components/MetricCard";
import StockChart from "@/components/StockChart";
import StockNews from "@/components/StockNews";
import { usePortfolio } from "@/context/PortfolioContext";
import { convertCurrency, formatCurrency, formatPercent, formatTime, getMarketStatus, getMarketStatusLocal, MarketStatus } from "@/lib/utils";
import { stockAPI, userAPI, StockQuote, SearchResult, type RateSource } from "@/lib/api";

export default function TradePage() {
  return (
    <Suspense>
      <TradePageContent />
    </Suspense>
  );
}

function TradePageContent() {
  const searchParams = useSearchParams();
  const {
    stocks,
    crypto,
    holdings,
    buyingPower,
    transactions,
    orders,
    settings,
    executeTrade,
    createLimitOrder,
    cancelLimitOrder,
    getStockBySymbol,
    market,
    currency,
  } = usePortfolio();

  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showSearchResults, setShowSearchResults] = useState(false);

  // Trade state
  const [selectedSymbol, setSelectedSymbol] = useState(market === "IN" ? "RELIANCE.NS" : "AAPL");
  const [selectedQuote, setSelectedQuote] = useState<StockQuote | null>(null);
  const [orderType, setOrderType] = useState<"BUY" | "SELL">("BUY");
  const [quantity, setQuantity] = useState(1);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [isLoadingQuote, setIsLoadingQuote] = useState(false);

  // Market/Limit state
  const [marketOrLimit, setMarketOrLimit] = useState<"MARKET" | "LIMIT">(
    (settings.defaultOrderType === "LIMIT" ? "LIMIT" : "MARKET")
  );
  const [limitPrice, setLimitPrice] = useState<string>("");

  // Confirm dialog state
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  // Where the server's exchange rates come from; cross-currency trades pause when they aren't current.
  const [rateSource, setRateSource] = useState<RateSource | null>(null);
  // Ticks so the "price from N min ago" note stays true while the page sits open.
  const [now, setNow] = useState(() => Date.now());

  // Update marketOrLimit when settings change
  useEffect(() => {
    setMarketOrLimit(settings.defaultOrderType === "LIMIT" ? "LIMIT" : "MARKET");
  }, [settings.defaultOrderType]);

  // Re-check market status every 30 seconds
  const [marketTick, setMarketTick] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => setMarketTick((t) => t + 1), 30000);
    return () => clearInterval(interval);
  }, []);

  // Market status (async, holiday-aware via backend)
  const [marketStatus, setMarketStatus] = useState<MarketStatus>(() =>
    getMarketStatusLocal(market, selectedSymbol)
  );

  useEffect(() => {
    // Crypto is handled synchronously — no API call needed
    if (selectedSymbol.toUpperCase().includes('-USD')) {
      setMarketStatus(getMarketStatusLocal(market, selectedSymbol));
      return;
    }

    let cancelled = false;
    getMarketStatus(market, selectedSymbol).then((status) => {
      if (!cancelled) setMarketStatus(status);
    });
    return () => { cancelled = true; };
  }, [market, selectedSymbol, marketTick]);

  // Get holding for selected symbol
  const selectedHolding = holdings.find((h) => h.symbol === selectedSymbol);

  // Use selected quote price or fall back to context
  const currentPrice = selectedQuote?.price || getStockBySymbol(selectedSymbol)?.price || 0;
  const effectivePrice = marketOrLimit === "LIMIT" && limitPrice ? parseFloat(limitPrice) : currentPrice;
  const estimatedTotal = quantity * effectivePrice;
  const sourceCurrency = selectedQuote?.currency || getStockBySymbol(selectedSymbol)?.currency || 'USD';
  // Buying power is in the account's currency; the stock may be priced in another.
  const inAccountCurrency = (amount: number) => convertCurrency(amount, sourceCurrency, currency);
  const estimatedCost = inAccountCurrency(estimatedTotal);
  const isForeignCurrency = sourceCurrency !== currency;
  const fxPaused = isForeignCurrency && rateSource !== null && !rateSource.trusted;
  const quoteAge = describeQuoteAge(selectedQuote?.timestamp ?? null, now);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!isForeignCurrency) return;
    let cancelled = false;
    userAPI.getExchangeRates()
      .then((res) => { if (!cancelled) setRateSource(res.source ?? null); })
      .catch(() => { /* the server still refuses a trade it can't price; the ticket just shows no source */ });
    return () => { cancelled = true; };
  }, [isForeignCurrency]);

  // Recent transactions
  const recentTrades = transactions.slice(0, 5);

  // Pending orders
  const pendingOrders = orders.filter(o => o.status === "PENDING");

  // Set symbol from URL query param
  useEffect(() => {
    const symbolParam = searchParams.get("symbol");
    if (symbolParam) {
      setSelectedSymbol(symbolParam.toUpperCase());
      fetchQuote(symbolParam.toUpperCase());
    }
    // A link from a chart's Buy or Sell chance opens the ticket on that side.
    const sideParam = searchParams.get("side")?.toUpperCase();
    if (sideParam === "BUY" || sideParam === "SELL") setOrderType(sideParam);
  }, [searchParams]);

  // Update default symbol when market changes (only if no URL param is set)
  useEffect(() => {
    const symbolParam = searchParams.get("symbol");
    if (symbolParam) return;
    const defaultSymbol = market === "IN" ? "RELIANCE.NS" : "AAPL";
    setSelectedSymbol(defaultSymbol);
    setSelectedQuote(null);
    fetchQuote(defaultSymbol);
  }, [market]);

  // Fetch quote for selected symbol
  const fetchQuote = useCallback(async (symbol: string) => {
    setIsLoadingQuote(true);
    try {
      const result = await stockAPI.getQuote(symbol);
      if (result.success && result.data) {
        setSelectedQuote(result.data);
      }
    } catch (error) {
      console.error("Failed to fetch quote:", error);
    } finally {
      setIsLoadingQuote(false);
    }
  }, []);

  // Search for stocks
  const handleSearch = useCallback(async (query: string) => {
    if (query.length < 2) {
      setSearchResults([]);
      setShowSearchResults(false);
      return;
    }

    setIsSearching(true);
    setShowSearchResults(true);

    try {
      const results = await stockAPI.search(query, market);
      setSearchResults(results.results.slice(0, 8));
    } catch (error) {
      console.error("Search error:", error);
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  }, [market]);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchQuery) {
        handleSearch(searchQuery);
      } else {
        setSearchResults([]);
        setShowSearchResults(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery, handleSearch]);

  // Select a stock from search
  const selectStock = (result: SearchResult) => {
    setSelectedSymbol(result.symbol);
    setSelectedQuote(null);
    setSearchQuery("");
    setShowSearchResults(false);
    setQuantity(1);
    setLimitPrice("");
    fetchQuote(result.symbol);
  };

  // Handle trade execution (or show confirm dialog)
  const handleTradeClick = () => {
    if (settings.confirmTrades) {
      setShowConfirmDialog(true);
    } else {
      executeTradeOrOrder();
    }
  };

  // Actually execute the trade/order
  const executeTradeOrOrder = async () => {
    setShowConfirmDialog(false);
    const stockName = selectedQuote?.name || getStockBySymbol(selectedSymbol)?.name || selectedSymbol;

    if (marketOrLimit === "LIMIT") {
      const lp = parseFloat(limitPrice);
      if (!lp || lp <= 0) return;
      const outcome = await createLimitOrder(orderType, selectedSymbol, stockName, quantity, lp);
      if (outcome.ok) {
        setMessage({
          type: "success",
          text: `Limit order placed: ${orderType} ${quantity} ${selectedSymbol} @ ${formatCurrency(lp, false, { sourceCurrency })}`,
        });
        setQuantity(1);
        setLimitPrice("");
      } else {
        setMessage({ type: "error", text: outcome.error });
      }
    } else {
      if (!currentPrice) return;
      const outcome = await executeTrade(orderType, selectedSymbol, stockName, quantity);
      if (outcome.ok) {
        setMessage({
          type: "success",
          text: `${orderType === "BUY" ? "Bought" : "Sold"} ${quantity} ${selectedSymbol} @ ${formatCurrency(outcome.price, false, { sourceCurrency })}`,
        });
        setQuantity(1);
        fetchQuote(selectedSymbol);
      } else {
        setMessage({ type: "error", text: outcome.error });
      }
    }

    setTimeout(() => setMessage(null), 4000);
  };

  // Can trade validation
  const canTrade = useMemo(() => {
    // Limit orders don't require market to be open
    if (marketOrLimit === "MARKET" && !marketStatus.isOpen) return false;
    if (fxPaused) return false;
    if (quantity < 1) return false;

    if (marketOrLimit === "LIMIT") {
      const lp = parseFloat(limitPrice);
      if (!lp || lp <= 0) return false;
      const total = inAccountCurrency(quantity * lp);
      if (orderType === "BUY") return total <= buyingPower;
      return !!(selectedHolding && selectedHolding.shares >= quantity);
    }

    if (!currentPrice) return false;
    if (orderType === "BUY") return estimatedCost <= buyingPower;
    return !!(selectedHolding && selectedHolding.shares >= quantity);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- inAccountCurrency depends only on the two currencies
  }, [orderType, estimatedCost, sourceCurrency, currency, buyingPower, selectedHolding, quantity, currentPrice, marketStatus.isOpen, marketOrLimit, limitPrice, fxPaused]);

  // Quick quantity buttons
  const setQuantityPercent = (percent: number) => {
    const price = marketOrLimit === "LIMIT" && limitPrice ? parseFloat(limitPrice) : currentPrice;
    if (orderType === "BUY" && price > 0) {
      const maxShares = Math.floor((buyingPower * percent) / inAccountCurrency(price));
      setQuantity(Math.max(1, maxShares));
    } else if (orderType === "SELL" && selectedHolding) {
      const shares = Math.floor(selectedHolding.shares * percent);
      setQuantity(Math.max(1, shares));
    }
  };

  // Button text
  const getButtonText = () => {
    if (marketOrLimit === "MARKET" && !marketStatus.isOpen) {
      return `${marketStatus.marketName} Market Closed`;
    }
    if (marketOrLimit === "LIMIT" && (!limitPrice || parseFloat(limitPrice) <= 0)) {
      return "Enter Limit Price";
    }
    if (fxPaused) {
      return `${sourceCurrency} trades paused`;
    }
    if (!canTrade) {
      return orderType === "BUY" ? "Insufficient Funds" : "Insufficient Shares";
    }
    if (marketOrLimit === "LIMIT") {
      return `Place Limit Order`;
    }
    return `${orderType === "BUY" ? "Buy" : "Sell"} ${quantity} ${selectedSymbol}`;
  };

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        <PageHeader
          title="Trade"
          subtitle="Search any stock or crypto to start trading"
        />

        {/* Success/Error Message */}
        {message && (
          <div
            role="status"
            className={`notice items-center ${
              message.type === "success" ? "notice-success" : "notice-error"
            }`}
          >
            {message.type === "success" ? (
              <TrendingUp size={16} aria-hidden="true" className="text-success shrink-0" />
            ) : (
              <TrendingDown size={16} aria-hidden="true" className="text-error shrink-0" />
            )}
            <span className="font-medium tabular-nums">{message.text}</span>
          </div>
        )}

        {/* Main Trade Area. From xl up the order ticket sits beside the chart, as before.
            Below xl it is one column in reading order: search, quote, chart, ticket, news. */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_380px] xl:grid-rows-[auto_auto_auto_1fr] xl:gap-x-6">
          {/* Search Bar */}
          <div className="relative min-w-0 xl:col-start-1 xl:row-start-1">
            <Search
              size={18}
              aria-hidden="true"
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value.toUpperCase())}
              placeholder="Search by name or symbol (e.g., AAPL, Tesla, BTC)..."
              aria-label="Search by name or symbol"
              autoComplete="off"
              spellCheck={false}
              className="field min-h-11 pl-11 pr-20 text-base"
            />
            <div className="absolute inset-y-0 right-1.5 flex items-center gap-1">
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setShowSearchResults(false);
                  }}
                  aria-label="Clear search"
                  className="btn btn-ghost btn-icon"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              )}
              {isSearching && (
                <Loader2
                  size={16}
                  aria-hidden="true"
                  className="mr-2 text-muted animate-spin motion-reduce:animate-none"
                />
              )}
            </div>

            {/* Search Results Dropdown */}
            {showSearchResults && (
              <div className="popover absolute top-full left-0 right-0 mt-1 z-20 overflow-hidden">
                {isSearching ? (
                  <div className="flex items-center justify-center py-8" role="status" aria-label="Searching">
                    <Loader2
                      size={20}
                      aria-hidden="true"
                      className="text-muted animate-spin motion-reduce:animate-none"
                    />
                  </div>
                ) : searchResults.length > 0 ? (
                  <div className="py-1">
                    {searchResults.map((result) => (
                      <button
                        type="button"
                        key={result.symbol}
                        onClick={() => selectStock(result)}
                        className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-paper-3 transition-colors"
                      >
                        <span
                          className="w-9 h-9 shrink-0 rounded-md bg-paper-3 grid place-items-center text-xs font-semibold text-ink-2"
                          aria-hidden="true"
                        >
                          {result.symbol.slice(0, 2)}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block ticker text-sm">{result.symbol}</span>
                          <span className="block text-xs text-muted truncate">{result.name}</span>
                        </span>
                        {result.type && <span className="tag">{result.type}</span>}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="empty py-8">
                    <Search size={22} aria-hidden="true" className="text-muted" />
                    <span className="empty-title">No results for &quot;{searchQuery}&quot;</span>
                    <span className="text-xs text-muted">Try a different symbol</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Selected Stock Card */}
          <section
            className="panel p-5 sm:p-6 min-w-0 xl:col-start-1 xl:row-start-2"
            aria-labelledby="trade-symbol"
          >
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 mb-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <h2 id="trade-symbol" className="ticker text-2xl">
                    {selectedSymbol}
                  </h2>
                  {isLoadingQuote && (
                    <Loader2
                      size={16}
                      role="img"
                      aria-label="Loading quote"
                      className="text-muted animate-spin motion-reduce:animate-none"
                    />
                  )}
                </div>
                <span className="text-sm text-muted">
                  {selectedQuote?.name || getStockBySymbol(selectedSymbol)?.name || selectedSymbol}
                </span>
              </div>
              <div className="ml-auto text-right">
                <div className="figure-lg text-3xl">
                  {formatCurrency(currentPrice, false, { sourceCurrency })}
                </div>
                {selectedQuote && (
                  <div
                    className={`flex items-center justify-end gap-1 mt-0.5 text-sm font-medium tabular-nums ${
                      selectedQuote.changePercent >= 0 ? "up" : "down"
                    }`}
                  >
                    {selectedQuote.changePercent >= 0 ? (
                      <ArrowUpRight size={15} aria-hidden="true" />
                    ) : (
                      <ArrowDownRight size={15} aria-hidden="true" />
                    )}
                    {formatCurrency(Math.abs(selectedQuote.change), false, { sourceCurrency })} ({formatPercent(selectedQuote.changePercent)})
                  </div>
                )}
              </div>
            </div>

            {/* Stock Stats */}
            {selectedQuote && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 pt-4 border-t border-rule">
                <div className="flex flex-col gap-0.5">
                  <span className="label">Open</span>
                  <span className="text-sm font-medium tabular-nums text-ink">
                    {formatCurrency(selectedQuote.open, false, { sourceCurrency })}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="label">High</span>
                  <span className="text-sm font-medium tabular-nums text-ink">
                    {formatCurrency(selectedQuote.high, false, { sourceCurrency })}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="label">Low</span>
                  <span className="text-sm font-medium tabular-nums text-ink">
                    {formatCurrency(selectedQuote.low, false, { sourceCurrency })}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="label">Prev Close</span>
                  <span className="text-sm font-medium tabular-nums text-ink">
                    {formatCurrency(selectedQuote.previousClose, false, { sourceCurrency })}
                  </span>
                </div>
              </div>
            )}

            {/* Holding info */}
            {selectedHolding && (
              <div className="mt-4 pt-4 border-t border-rule flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span className="text-sm text-muted">Your Position</span>
                <div className="flex items-baseline gap-3 tabular-nums">
                  <span className="text-sm font-medium text-ink">
                    {selectedHolding.shares} shares
                  </span>
                  <span className="text-sm text-muted">
                    {formatCurrency(selectedHolding.shares * currentPrice, false, { sourceCurrency })}
                  </span>
                </div>
              </div>
            )}
          </section>

          {/* Price Chart */}
          <div className="min-w-0 xl:col-start-1 xl:row-start-3">
            <StockChart symbol={selectedSymbol} onPickSide={setOrderType} />
          </div>

          {/* Right Panel - Order Form */}
          <div className="flex flex-col gap-5 min-w-0 xl:col-start-2 xl:row-start-1 xl:row-span-4">
            {/* Order Form */}
            <section className="panel p-5 flex flex-col gap-4" aria-label="Order ticket">
              {/* Buy/Sell Toggle: the chosen side carries its up/down colour */}
              <div className="seg flex w-full" role="group" aria-label="Order side">
                <button
                  type="button"
                  onClick={() => setOrderType("BUY")}
                  aria-pressed={orderType === "BUY"}
                  className={`seg-item flex-1 min-h-9 text-sm focus-visible:z-10 ${
                    orderType === "BUY" ? "bg-up text-accent-ink" : ""
                  }`}
                >
                  Buy
                </button>
                <button
                  type="button"
                  onClick={() => setOrderType("SELL")}
                  aria-pressed={orderType === "SELL"}
                  className={`seg-item flex-1 min-h-9 text-sm focus-visible:z-10 ${
                    orderType === "SELL" ? "bg-down text-accent-ink" : ""
                  }`}
                >
                  Sell
                </button>
              </div>

              {/* Market/Limit Selector with Tooltips (on hover, and on keyboard focus but not after a click) */}
              <div className="seg flex w-full" role="group" aria-label="Order type">
                <div className="relative flex flex-1 group/market">
                  <button
                    type="button"
                    onClick={() => setMarketOrLimit("MARKET")}
                    aria-pressed={marketOrLimit === "MARKET"}
                    aria-describedby="trade-tip-market"
                    className={`peer seg-item flex-1 focus-visible:z-10 ${
                      marketOrLimit === "MARKET" ? "is-active" : ""
                    }`}
                  >
                    Market
                  </button>
                  <div
                    id="trade-tip-market"
                    role="tooltip"
                    className="popover absolute top-full left-1/2 -translate-x-1/2 mt-2 w-56 px-3 py-2 text-xs text-ink-2 opacity-0 invisible group-hover/market:opacity-100 group-hover/market:visible peer-focus-visible:opacity-100 peer-focus-visible:visible pointer-events-none transition-opacity z-50"
                  >
                    Fills right away at a fresh price while the market is open. It can differ a little from the price shown here.
                  </div>
                </div>
                <div className="relative flex flex-1 group/limit">
                  <button
                    type="button"
                    onClick={() => setMarketOrLimit("LIMIT")}
                    aria-pressed={marketOrLimit === "LIMIT"}
                    aria-describedby="trade-tip-limit"
                    className={`peer seg-item flex-1 focus-visible:z-10 ${
                      marketOrLimit === "LIMIT" ? "is-active" : ""
                    }`}
                  >
                    Limit
                  </button>
                  <div
                    id="trade-tip-limit"
                    role="tooltip"
                    className="popover absolute top-full left-1/2 -translate-x-1/2 mt-2 w-56 px-3 py-2 text-xs text-ink-2 opacity-0 invisible group-hover/limit:opacity-100 group-hover/limit:visible peer-focus-visible:opacity-100 peer-focus-visible:visible pointer-events-none transition-opacity z-50"
                  >
                    Executes only when the price reaches your specified limit. May not fill if the price doesn&apos;t reach your target.
                  </div>
                </div>
              </div>

              {/* Market Closed Banner (only for market orders) */}
              {marketOrLimit === "MARKET" && !marketStatus.isOpen && (
                <div className="notice notice-warn" role="status">
                  <Clock size={16} aria-hidden="true" className="text-warn shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <span className="block text-sm font-medium text-ink">Market Closed</span>
                    <p className="text-xs text-ink-2 mt-0.5">{marketStatus.reason}</p>
                  </div>
                </div>
              )}

              {/* Limit Price Input */}
              {marketOrLimit === "LIMIT" && (
                <div className="flex flex-col gap-2">
                  <label htmlFor="trade-limit-price" className="field-label mb-0">
                    Limit Price
                  </label>
                  <input
                    id="trade-limit-price"
                    type="text"
                    inputMode="decimal"
                    value={limitPrice}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "" || /^\d*\.?\d*$/.test(val)) {
                        setLimitPrice(val);
                      }
                    }}
                    placeholder={currentPrice ? currentPrice.toFixed(2) : "0.00"}
                    className="field text-base tabular-nums"
                  />
                  {currentPrice > 0 && (
                    <div className="seg flex w-full" role="group" aria-label="Limit price presets">
                      {[0.95, 0.98, 1.0, 1.02, 1.05].map((mult) => (
                        <button
                          type="button"
                          key={mult}
                          onClick={() => setLimitPrice((currentPrice * mult).toFixed(2))}
                          className="seg-item flex-1 px-1 tabular-nums focus-visible:z-10"
                        >
                          {mult === 1 ? "Current" : `${mult > 1 ? "+" : ""}${((mult - 1) * 100).toFixed(0)}%`}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Quantity */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="trade-quantity" className="field-label mb-0">
                    Quantity
                  </label>
                  {orderType === "SELL" && selectedHolding && (
                    <span className="text-xs text-muted tabular-nums">
                      Max: {selectedHolding.shares}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setQuantity(Math.max(1, quantity - 1))}
                    aria-label="Decrease quantity"
                    className="btn btn-secondary aspect-square px-0"
                  >
                    <Minus size={16} aria-hidden="true" />
                  </button>
                  <input
                    id="trade-quantity"
                    type="number"
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value) || 1))}
                    className="field flex-1 min-w-0 text-center text-base font-semibold tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setQuantity(quantity + 1)}
                    aria-label="Increase quantity"
                    className="btn btn-secondary aspect-square px-0"
                  >
                    <Plus size={16} aria-hidden="true" />
                  </button>
                </div>

                {/* Quick Quantity Buttons */}
                <div className="seg flex w-full" role="group" aria-label="Quantity presets">
                  {[0.25, 0.5, 0.75, 1].map((pct) => (
                    <button
                      type="button"
                      key={pct}
                      onClick={() => setQuantityPercent(pct)}
                      className="seg-item flex-1 tabular-nums focus-visible:z-10"
                    >
                      {pct * 100}%
                    </button>
                  ))}
                </div>
              </div>

              {/* Order Summary */}
              <div className="well flex flex-col gap-2.5 p-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-muted">
                    {marketOrLimit === "LIMIT" ? "Limit Price" : "Market Price"}
                  </span>
                  <span className="text-sm tabular-nums text-ink">
                    {formatCurrency(effectivePrice, false, { sourceCurrency })}
                  </span>
                </div>
                {marketOrLimit === "MARKET" && quoteAge && (
                  <p className="text-right text-xs text-muted">{quoteAge}</p>
                )}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-muted">Quantity</span>
                  <span className="text-sm tabular-nums text-ink">
                    {quantity}
                  </span>
                </div>
                <div className="h-px bg-rule" />
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-medium text-ink">
                    Estimated Total
                  </span>
                  <span className="figure text-lg text-ink">
                    {formatCurrency(estimatedTotal, false, { sourceCurrency })}
                  </span>
                </div>
                {isForeignCurrency && estimatedTotal > 0 && (
                  <p className="text-right text-xs text-muted">
                    {formatCurrency(estimatedTotal, false, { currency: sourceCurrency, convertFromUSD: false })} at{' '}
                    {rateLine(sourceCurrency, currency, rateSource)}
                  </p>
                )}
                {fxPaused && (
                  <p role="status" className="notice notice-warn">
                    Current exchange rates can&apos;t be fetched right now, so trades between {sourceCurrency} and{' '}
                    {currency} are paused. Trades in {currency} still work.
                  </p>
                )}
              </div>

              {/* Available Balance */}
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted">
                  {orderType === "BUY" ? "Buying Power" : "Available Shares"}
                </span>
                <span className="tabular-nums text-ink">
                  {orderType === "BUY"
                    ? formatCurrency(buyingPower, false, { convertFromUSD: false })
                    : selectedHolding
                    ? selectedHolding.shares
                    : 0}
                </span>
              </div>

              {/* Place Order Button: the screen's one primary action. Disabled, it drops the
                  accent and stays legible, because its label is the reason (closed, funds, price). */}
              <button
                type="button"
                onClick={handleTradeClick}
                disabled={!canTrade}
                className="btn btn-primary btn-block min-h-11 tabular-nums disabled:bg-paper-3 disabled:text-muted disabled:opacity-100"
              >
                {getButtonText()}
              </button>
            </section>

            {/* Pending Orders */}
            {pendingOrders.length > 0 && (
              <section className="panel overflow-hidden" aria-labelledby="trade-pending">
                <div className="panel-head">
                  <h2 id="trade-pending" className="panel-title">
                    Pending orders <span className="tabular-nums text-muted">({pendingOrders.length})</span>
                  </h2>
                </div>
                <div>
                  {pendingOrders.map((order) => (
                    <div key={order.id} className="list-row justify-between">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="tag min-w-11 justify-center"
                        >
                          {order.type.charAt(0) + order.type.slice(1).toLowerCase()}
                        </span>
                        <div className="min-w-0">
                          <span className="ticker text-sm">{order.symbol}</span>
                          <div className="text-xs text-muted tabular-nums">
                            {order.shares} @ {formatCurrency(order.price)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => cancelLimitOrder(order.id)}
                        aria-label={`Cancel ${order.type} order for ${order.symbol}`}
                        className="btn btn-danger btn-sm"
                      >
                        Cancel
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Recent Trades */}
            <section className="panel flex flex-col overflow-hidden flex-1" aria-labelledby="trade-recent">
              <div className="panel-head">
                <h2 id="trade-recent" className="panel-title">Recent trades</h2>
              </div>
              {recentTrades.length > 0 ? (
                <div>
                  {recentTrades.map((trade) => (
                    <div
                      key={trade.id}
                      className={`list-row justify-between ${settings.compactMode ? "py-2" : "py-3"}`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="tag min-w-11 justify-center"
                        >
                          {trade.type.charAt(0) + trade.type.slice(1).toLowerCase()}
                        </span>
                        <span className="ticker text-sm truncate">{trade.symbol}</span>
                      </div>
                      <div className="text-right text-sm tabular-nums text-ink whitespace-nowrap">
                        {trade.shares} @ {formatCurrency(trade.price, false, { sourceCurrency: trade.currency })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty py-6">No recent trades</div>
              )}
            </section>
          </div>

          {/* Stock News */}
          <div className="min-w-0 xl:col-start-1 xl:row-start-4 xl:self-start">
            <StockNews symbol={selectedSymbol} />
          </div>
        </div>
      </main>

      {/* Confirm Trade Dialog */}
      {showConfirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 scrim">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="trade-confirm-title"
            className="dialog w-full max-w-[400px] p-6"
          >
            <div className="flex items-center justify-between gap-3 mb-5">
              <h2 id="trade-confirm-title" className="text-base font-semibold text-ink">
                Confirm {marketOrLimit === "LIMIT" ? "Limit Order" : "Trade"}
              </h2>
              <button
                type="button"
                onClick={() => setShowConfirmDialog(false)}
                aria-label="Close"
                className="btn btn-ghost btn-icon"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="well flex flex-col gap-2.5 p-4 mb-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted">Action</span>
                <span className="tag">
                  {orderType === "BUY" ? "Buy" : "Sell"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted">Symbol</span>
                <span className="ticker text-sm">{selectedSymbol}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted">Order Type</span>
                <span className="text-sm text-ink">{marketOrLimit === "LIMIT" ? "Limit" : "Market"}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted">
                  {marketOrLimit === "LIMIT" ? "Limit Price" : "Market Price"}
                </span>
                <span className="text-sm tabular-nums text-ink">
                  {formatCurrency(effectivePrice, false, { sourceCurrency })}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted">Quantity</span>
                <span className="text-sm tabular-nums text-ink">{quantity}</span>
              </div>
              {marketOrLimit === "MARKET" && quoteAge && (
                <p className="text-right text-xs text-muted">
                  {quoteAge}. The fill uses a fresh price.
                </p>
              )}
              <div className="h-px bg-rule" />
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-medium text-ink">Estimated Total</span>
                <span className="figure text-lg text-ink">
                  {formatCurrency(estimatedTotal, false, { sourceCurrency })}
                </span>
              </div>
              {isForeignCurrency && estimatedTotal > 0 && (
                <p className="text-right text-xs text-muted">
                  {formatCurrency(estimatedTotal, false, { currency: sourceCurrency, convertFromUSD: false })} at{' '}
                  {rateLine(sourceCurrency, currency, rateSource)}
                </p>
              )}
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setShowConfirmDialog(false)}
                className="btn btn-secondary flex-1"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeTradeOrOrder}
                className="btn btn-primary flex-1"
              >
                Confirm {orderType === "BUY" ? "Buy" : "Sell"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** "Price from 2:31 PM (4 min ago)", or null when the quote has no time. */
function describeQuoteAge(timestamp: string | null, now: number): string | null {
  if (!timestamp) return null;
  const at = new Date(timestamp);
  if (isNaN(at.getTime())) return null;
  const minutes = Math.max(0, Math.round((now - at.getTime()) / 60_000));
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return minutes < 1 ? `Price from ${time} (just now)` : `Price from ${time} (${minutes} min ago)`;
}

/** "the rate of 1 USD = 92.38 INR from the European Central Bank (18 Dec)". */
function rateLine(from: string, to: string, source: RateSource | null): string {
  const rate = convertCurrency(1, from, to);
  const digits = rate >= 100 ? 2 : rate >= 1 ? 4 : 6;
  const pair = `1 ${from} = ${rate.toFixed(digits)} ${to}`;
  if (!source) return pair;
  const day = source.asOf ? new Date(source.asOf) : null;
  const when = day && !isNaN(day.getTime())
    ? ` (${day.toLocaleDateString([], { day: "numeric", month: "short" })})`
    : "";
  return `${pair}, ${source.label}${when}`;
}
