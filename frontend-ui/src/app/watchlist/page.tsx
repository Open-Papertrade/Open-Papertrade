"use client";

import { useState, useMemo, useCallback, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  Plus,
  Star,
  ArrowUp,
  ArrowDown,
  ArrowUpRight,
  ArrowDownRight,
  X,
  Bell,
  BellOff,
  Eye,
  Filter,
  Loader2,
  AlertCircle,
  Trash2,
  ShoppingCart,
  Check,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import PageHeader from "@/components/PageHeader";
import { usePortfolio } from "@/context/PortfolioContext";
import { formatCurrency, formatPercent } from "@/lib/utils";
import { stockAPI } from "@/lib/api";

type SortOption = "name" | "price" | "change" | "changePercent";
type FilterOption = "all" | "starred" | "gainers" | "losers";

export default function WatchlistPage() {
  const router = useRouter();
  const {
    watchlist,
    alerts,
    stocks,
    crypto,
    market,
    settings,
    notifications,
    toggleWatchlistStar,
    removeFromWatchlist,
    addToWatchlist,
    toggleAlert,
    addAlert,
    removeAlert,
    getStockBySymbol,
    error,
  } = usePortfolio();

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Array<{ symbol: string; name: string }>>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showAddAlert, setShowAddAlert] = useState(false);
  const [selectedSymbolForAlert, setSelectedSymbolForAlert] = useState<string | null>(null);
  const [newAlertCondition, setNewAlertCondition] = useState<"above" | "below">("above");
  const [newAlertPrice, setNewAlertPrice] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("name");
  const [filterBy, setFilterBy] = useState<FilterOption>("all");
  const [showFilters, setShowFilters] = useState(false);

  // Debounce timer ref
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Stats
  const upToday = watchlist.filter((w) => w.changePercent > 0).length;
  const downToday = watchlist.filter((w) => w.changePercent < 0).length;
  const starredCount = watchlist.filter((w) => w.starred).length;

  // Filter and sort watchlist
  const filteredWatchlist = useMemo(() => {
    let filtered = [...watchlist];

    // Apply filter
    switch (filterBy) {
      case "starred":
        filtered = filtered.filter((w) => w.starred);
        break;
      case "gainers":
        filtered = filtered.filter((w) => w.changePercent > 0);
        break;
      case "losers":
        filtered = filtered.filter((w) => w.changePercent < 0);
        break;
    }

    // Apply search
    if (searchQuery && !isSearching) {
      filtered = filtered.filter(
        (w) =>
          w.symbol.toLowerCase().includes(searchQuery.toLowerCase()) ||
          w.name.toLowerCase().includes(searchQuery.toLowerCase())
      );
    }

    // Apply sort
    filtered.sort((a, b) => {
      switch (sortBy) {
        case "price":
          return b.price - a.price;
        case "change":
          return b.change - a.change;
        case "changePercent":
          return b.changePercent - a.changePercent;
        default:
          return a.symbol.localeCompare(b.symbol);
      }
    });

    return filtered;
  }, [watchlist, searchQuery, isSearching, sortBy, filterBy]);

  // Search for stocks to add - with debouncing
  const handleSearch = useCallback((query: string) => {
    setSearchQuery(query);

    // Clear any pending search
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }

    if (query.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    // Show searching state immediately
    setIsSearching(true);

    // Debounce the API call by 300ms
    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const results = await stockAPI.search(query, market);
        // Filter out stocks already in watchlist
        const filtered = results.results.filter(
          (r) => !watchlist.find((w) => w.symbol === r.symbol)
        );
        setSearchResults(filtered.slice(0, 8));
      } catch (err) {
        console.error("Search failed:", err);
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 300);
  }, [watchlist, market]);

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
    };
  }, []);

  const handleAddToWatchlist = async (symbol: string, name: string) => {
    await addToWatchlist(symbol, name);
    setSearchQuery("");
    setSearchResults([]);
  };

  const handleAddAlert = () => {
    if (selectedSymbolForAlert && newAlertPrice) {
      addAlert(selectedSymbolForAlert, newAlertCondition, parseFloat(newAlertPrice));
      setShowAddAlert(false);
      setSelectedSymbolForAlert(null);
      setNewAlertPrice("");
    }
  };

  const openAlertModal = (symbol: string) => {
    const stock = watchlist.find((w) => w.symbol === symbol);
    setSelectedSymbolForAlert(symbol);
    setNewAlertPrice(stock ? stock.price.toString() : "");
    setShowAddAlert(true);
  };

  const navigateToTrade = (symbol: string) => {
    router.push(`/trade?symbol=${symbol}`);
  };

  // Get alerts for a symbol
  const getAlertsForSymbol = (symbol: string) => {
    return alerts.filter((a) => a.symbol === symbol);
  };

  // Empty state - show regardless of loading when watchlist is empty
  if (watchlist.length === 0) {
    return (
      <div className="app-shell">
        <Sidebar />
        <main className="app-main">
          <PageHeader
            title="Watchlist"
            subtitle="Track your favorite stocks and set price alerts"
          />

          <div className="flex-1 flex items-center justify-center">
            <div className="empty w-full max-w-md">
              <Eye size={28} aria-hidden="true" className="text-muted mb-1" />
              <h2 className="text-lg font-semibold text-ink">
                Your watchlist is empty
              </h2>
              <p className="text-sm text-muted">
                Start tracking stocks by searching and adding them to your watchlist.
                You’ll be able to monitor prices and set alerts.
              </p>

              {/* Quick search to add */}
              <div className="w-full max-w-sm mt-4 text-left">
                <div className="relative">
                  <Search
                    size={16}
                    aria-hidden="true"
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => handleSearch(e.target.value)}
                    placeholder="Search for a stock to add..."
                    aria-label="Search for a stock to add"
                    className="field pl-9 pr-9"
                  />
                  {isSearching && (
                    <Loader2
                      size={16}
                      aria-hidden="true"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted animate-spin"
                    />
                  )}

                  {/* Search results dropdown */}
                  {searchResults.length > 0 && (
                    <div className="popover absolute left-0 right-0 top-full mt-2 z-10 p-1">
                      {searchResults.map((result) => (
                        <button
                          key={result.symbol}
                          type="button"
                          onClick={() => handleAddToWatchlist(result.symbol, result.name)}
                          className="menu-item justify-between min-h-10"
                        >
                          <span className="min-w-0 truncate">
                            <span className="ticker text-sm">{result.symbol}</span>
                            <span className="text-xs text-muted ml-2">{result.name}</span>
                          </span>
                          <Plus size={16} aria-hidden="true" className="text-muted shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Quick picks */}
              <div className="flex flex-wrap gap-2 justify-center mt-2">
                {stocks.slice(0, 5).map((stock) => (
                  <button
                    key={stock.symbol}
                    type="button"
                    onClick={() => addToWatchlist(stock.symbol, stock.name)}
                    aria-label={`Add ${stock.symbol} to watchlist`}
                    className="btn btn-secondary btn-sm"
                  >
                    <Plus size={12} aria-hidden="true" />
                    {stock.symbol}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const statCard = "stat";

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        <PageHeader
          title="Watchlist"
          subtitle="Track your favorite stocks and set price alerts"
          onPrimaryClick={() => router.push("/trade")}
        />

        {/* Error Banner */}
        {error && (
          <div className="notice notice-error">
            <AlertCircle size={16} aria-hidden="true" className="text-error shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Stats Row: one stat strip */}
        <div className="stat-strip">
          <div className={statCard}>
            <span className="label">Watching
            </span>
            <span className="figure-lg">{watchlist.length}</span>
          </div>

          <div className={statCard}>
            <span className="label">Gainers
            </span>
            <span className="figure-lg">{upToday}</span>
          </div>

          <div className={statCard}>
            <span className="label">Losers
            </span>
            <span className="figure-lg">{downToday}</span>
          </div>

          <div className={statCard}>
            <span className="label">Active Alerts
            </span>
            <span className="figure-lg">{alerts.filter((a) => a.enabled).length}</span>
          </div>
        </div>

        {/* Main Content: side by side from xl, stacked below */}
        <div className="flex flex-col xl:flex-row gap-5 xl:flex-1 xl:min-h-0">
          {/* Watchlist */}
          <div className="panel min-w-0 flex flex-col xl:flex-1">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-rule">
              {/* Search */}
              <div className="relative flex-1 min-w-[12rem]">
                <Search
                  size={16}
                  aria-hidden="true"
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => handleSearch(e.target.value)}
                  placeholder="Search or add stocks..."
                  aria-label="Search or add stocks"
                  className="field pl-9 pr-10"
                />
                {isSearching && (
                  <Loader2
                    size={14}
                    aria-hidden="true"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted animate-spin"
                  />
                )}
                {searchQuery && !isSearching && (
                  <button
                    type="button"
                    onClick={() => { setSearchQuery(""); setSearchResults([]); }}
                    aria-label="Clear search"
                    className="btn btn-ghost btn-icon absolute right-1 top-1/2 -translate-y-1/2"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                )}

                {/* Search results */}
                {searchResults.length > 0 && (
                  <div className="popover absolute left-0 right-0 top-full mt-2 z-20 p-1">
                    <div className="label px-2 pt-1.5 pb-2">
                      Add to Watchlist
                    </div>
                    {searchResults.map((result) => (
                      <button
                        key={result.symbol}
                        type="button"
                        onClick={() => handleAddToWatchlist(result.symbol, result.name)}
                        className="menu-item justify-between min-h-10"
                      >
                        <span className="min-w-0 truncate">
                          <span className="ticker text-sm">{result.symbol}</span>
                          <span className="text-xs text-muted ml-2">{result.name}</span>
                        </span>
                        <Plus size={14} aria-hidden="true" className="text-muted shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Filter */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowFilters(!showFilters)}
                  aria-haspopup="menu"
                  aria-expanded={showFilters}
                  className="btn btn-secondary"
                >
                  <Filter
                    size={14}
                    aria-hidden="true"
                    className={filterBy !== "all" ? "text-accent" : "text-muted"}
                  />
                  {filterBy === "all" ? "Filter" : filterBy.charAt(0).toUpperCase() + filterBy.slice(1)}
                </button>

                {showFilters && (
                  <div role="menu" className="popover absolute right-0 top-full mt-2 w-40 z-20 p-1">
                    {(["all", "starred", "gainers", "losers"] as FilterOption[]).map((option) => (
                      <button
                        key={option}
                        type="button"
                        role="menuitemradio"
                        aria-checked={filterBy === option}
                        onClick={() => { setFilterBy(option); setShowFilters(false); }}
                        className="menu-item justify-between"
                      >
                        {option.charAt(0).toUpperCase() + option.slice(1)}
                        {filterBy === option && (
                          <Check size={14} aria-hidden="true" className="text-accent" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Sort */}
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Sort watchlist"
                className="field w-auto cursor-pointer"
              >
                <option value="name">Sort: Name</option>
                <option value="price">Sort: Price</option>
                <option value="change">Sort: Change</option>
                <option value="changePercent">Sort: % Change</option>
              </select>
            </div>

            {/* Watchlist Grid */}
            <div className="flex-1 min-h-0 overflow-auto">
              <div className="tile-grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
                {filteredWatchlist.map((stock) => {
                  const stockAlerts = getAlertsForSymbol(stock.symbol);
                  const hasActiveAlert = stockAlerts.some((a) => a.enabled);
                  const isPositive = stock.changePercent >= 0;

                  return (
                    <div
                      key={stock.symbol}
                      className={`${settings.compactMode ? "p-3" : "p-4"} hover:bg-paper-3 transition-colors group relative`}
                    >
                      {/* Header */}
                      <div className="flex items-start justify-between gap-2 mb-3">
                        <div
                          className="cursor-pointer min-w-0"
                          onClick={() => navigateToTrade(stock.symbol)}
                        >
                          <div className="ticker text-base hover:underline underline-offset-4">
                            {stock.symbol}
                          </div>
                          <div className="text-xs text-muted truncate">
                            {stock.name}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {hasActiveAlert && (
                            <Bell size={12} role="img" aria-label="Price alert on" className="text-accent" />
                          )}
                          <button
                            type="button"
                            onClick={() => toggleWatchlistStar(stock.symbol)}
                            aria-pressed={stock.starred}
                            aria-label={`Star ${stock.symbol}`}
                            title={stock.starred ? "Starred" : "Star"}
                            className={`btn btn-ghost btn-icon ${
                              stock.starred ? "text-accent" : "text-muted hover:text-ink"
                            }`}
                          >
                            <Star
                              size={14}
                              aria-hidden="true"
                              className={stock.starred ? "fill-current" : ""}
                            />
                          </button>
                        </div>
                      </div>

                      {/* Price */}
                      <div className="mb-3">
                        <div className="text-xl font-semibold tabular-nums text-ink">
                          {formatCurrency(stock.price, false, { sourceCurrency: stock.currency || "USD" })}
                        </div>
                        <div
                          className={`flex items-center gap-1 mt-1 text-xs font-medium tabular-nums ${
                            isPositive ? "up" : "down"
                          }`}
                        >
                          {isPositive ? (
                            <ArrowUpRight size={14} aria-hidden="true" />
                          ) : (
                            <ArrowDownRight size={14} aria-hidden="true" />
                          )}
                          <span>
                            {formatCurrency(Math.abs(stock.change), false, { sourceCurrency: stock.currency || "USD" })} ({formatPercent(stock.changePercent)})
                          </span>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center gap-1 pt-3 border-t border-rule">
                        <button
                          type="button"
                          onClick={() => navigateToTrade(stock.symbol)}
                          className="btn btn-secondary btn-sm flex-1 mr-1"
                        >
                          <ShoppingCart size={12} aria-hidden="true" />
                          Trade
                        </button>
                        <button
                          type="button"
                          onClick={() => openAlertModal(stock.symbol)}
                          title="Set price alert"
                          aria-label={`Set a price alert for ${stock.symbol}`}
                          className="btn btn-ghost btn-icon"
                        >
                          <Bell size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFromWatchlist(stock.symbol)}
                          title="Remove from watchlist"
                          aria-label={`Remove ${stock.symbol} from watchlist`}
                          className="btn btn-ghost btn-icon hover:text-error"
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {filteredWatchlist.length === 0 && (
                <div className="empty py-16">
                  <Search size={28} aria-hidden="true" className="text-muted mb-1" />
                  <span className="text-sm text-muted">
                    {searchQuery ? "No stocks match your search" : "No stocks match the current filter"}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Alerts Panel */}
          <section
            className="panel w-full xl:w-[340px] xl:shrink-0 flex flex-col overflow-hidden"
            aria-labelledby="watchlist-alerts"
          >
            <div className="panel-head">
              <h2 id="watchlist-alerts" className="panel-title tabular-nums">
                Price Alerts ({alerts.length})
              </h2>
            </div>

            {/* Alerts List */}
            <div className="flex-1 min-h-0 overflow-auto">
              {alerts.length === 0 ? (
                <div className="empty py-12">
                  <BellOff size={28} aria-hidden="true" className="text-muted mb-1" />
                  <span className="empty-title">No alerts set</span>
                  <span className="text-xs text-muted">
                    Click the bell icon on any stock to create one
                  </span>
                </div>
              ) : (
                <div className="flex flex-col">
                  {alerts.map((alert) => {
                    const watchlistItem = watchlist.find((w) => w.symbol === alert.symbol);
                    const currentPrice = watchlistItem?.price || alert.currentPrice;
                    const currency = watchlistItem?.currency || "USD";
                    const distance = alert.condition === "above"
                      ? ((alert.targetPrice - currentPrice) / currentPrice) * 100
                      : ((currentPrice - alert.targetPrice) / currentPrice) * 100;
                    const isClose = Math.abs(distance) < 5;
                    const isTriggered = alert.condition === "above"
                      ? currentPrice >= alert.targetPrice
                      : currentPrice <= alert.targetPrice;
                    const showTriggered = isTriggered && notifications.priceAlerts;

                    return (
                      <div
                        key={alert.id}
                        className={`px-4 py-3 border-b border-rule last:border-b-0 transition-colors ${
                          showTriggered
                            ? "bg-accent/10 shadow-[inset_2px_0_0_var(--color-accent)]"
                            : isClose
                            ? "shadow-[inset_2px_0_0_var(--color-accent)]"
                            : ""
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {alert.condition === "above" ? (
                              <ArrowUp size={14} aria-hidden="true" className="text-muted shrink-0" />
                            ) : (
                              <ArrowDown size={14} aria-hidden="true" className="text-muted shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="ticker text-sm">
                                {alert.symbol}
                              </div>
                              <div className="text-xs text-muted tabular-nums">
                                {alert.condition === "above" ? "Above" : "Below"}{" "}
                                {formatCurrency(alert.targetPrice, false, { sourceCurrency: currency })}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => removeAlert(alert.id)}
                            title="Delete alert"
                            aria-label={`Delete the ${alert.symbol} alert`}
                            className="btn btn-ghost btn-icon hover:text-error"
                          >
                            <X size={14} aria-hidden="true" />
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-3">
                          <div className="text-xs text-muted tabular-nums">
                            Current: {formatCurrency(currentPrice, false, { sourceCurrency: currency })}
                            {showTriggered ? (
                              <span className="ml-2 text-accent font-medium">Triggered!</span>
                            ) : (
                              <span className="ml-2">
                                ({distance > 0 ? "+" : ""}{distance.toFixed(1)}%)
                              </span>
                            )}
                          </div>

                          {/* On/off switch: the knob slides with a transform */}
                          <button
                            type="button"
                            role="switch"
                            aria-checked={alert.enabled}
                            aria-label={`${alert.symbol} alert`}
                            onClick={() => toggleAlert(alert.id)}
                            className={`relative w-9 h-5 shrink-0 rounded-full transition-colors ${
                              alert.enabled ? "bg-accent" : "bg-field"
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-chalk transition-transform ${
                                alert.enabled ? "translate-x-4" : "translate-x-0"
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Add Alert Modal */}
        {showAddAlert && selectedSymbolForAlert && (
          <div className="fixed inset-0 scrim flex items-center justify-center z-50 px-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="watchlist-alert-title"
              className="dialog w-full max-w-[360px] p-6"
            >
              <div className="flex items-center justify-between gap-3 mb-5">
                <h2 id="watchlist-alert-title" className="text-lg font-semibold text-ink">
                  Set Price Alert
                </h2>
                <button
                  type="button"
                  onClick={() => { setShowAddAlert(false); setSelectedSymbolForAlert(null); }}
                  aria-label="Close"
                  className="btn btn-ghost btn-icon"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-col gap-4">
                <div>
                  <span className="field-label">Symbol</span>
                  <div className="flex items-center min-h-[38px] px-3 rounded-md bg-paper-3 ticker text-sm">
                    {selectedSymbolForAlert}
                  </div>
                </div>

                <div>
                  <span className="field-label">Condition</span>
                  <div className="seg w-full" role="group" aria-label="Condition">
                    <button
                      type="button"
                      onClick={() => setNewAlertCondition("above")}
                      aria-pressed={newAlertCondition === "above"}
                      className={`seg-item flex-1 ${newAlertCondition === "above" ? "is-active" : ""}`}
                    >
                      Price goes above
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewAlertCondition("below")}
                      aria-pressed={newAlertCondition === "below"}
                      className={`seg-item flex-1 ${newAlertCondition === "below" ? "is-active" : ""}`}
                    >
                      Price goes below
                    </button>
                  </div>
                </div>

                <label className="block">
                  <span className="field-label">Target Price</span>
                  <input
                    type="number"
                    value={newAlertPrice}
                    onChange={(e) => setNewAlertPrice(e.target.value)}
                    placeholder="0.00"
                    className="field tabular-nums"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleAddAlert}
                  disabled={!newAlertPrice}
                  className="btn btn-primary btn-block mt-1"
                >
                  Create Alert
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
