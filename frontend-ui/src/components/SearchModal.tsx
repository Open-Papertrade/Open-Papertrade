"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Search, X, TrendingUp, Plus, Star } from "lucide-react";
import { stockAPI, StockQuote } from "@/lib/api";
import { usePortfolio } from "@/context/PortfolioContext";
import { formatCurrency, formatPercent } from "@/lib/utils";
import { useRouter } from "next/navigation";

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface SearchResult {
  symbol: string;
  name: string;
  type?: string;
  exchange?: string;
  exchangeDisplay?: string;
  provider: string;
}

export default function SearchModal({ isOpen, onClose }: SearchModalProps) {
  const router = useRouter();
  const { addToWatchlist, watchlist, stocks, crypto, market } = usePortfolio();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [quotes, setQuotes] = useState<Record<string, StockQuote>>({});
  const [isSearching, setIsSearching] = useState(false);
  const [activeTab, setActiveTab] = useState<"search" | "popular">("popular");
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input when modal opens
  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener("keydown", handleKeyDown);
    }

    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Search for symbols (supports both symbol and company name search)
  const handleSearch = useCallback(async (searchQuery: string) => {
    if (searchQuery.length < 1) {
      setResults([]);
      return;
    }

    setIsSearching(true);
    setActiveTab("search");

    try {
      // Use search endpoint first (supports name-based search)
      // Pass market preference to filter results
      const searchResponse = await stockAPI.search(searchQuery, market);

      if (searchResponse.results.length > 0) {
        setResults(searchResponse.results);

        // Fetch quotes for search results
        const symbols = searchResponse.results.map(r => r.symbol).slice(0, 8);
        const quotesResponse = await stockAPI.getQuotes(symbols);
        const newQuotes: Record<string, StockQuote> = {};
        Object.entries(quotesResponse.quotes).forEach(([symbol, result]) => {
          if (result.success && result.data) {
            newQuotes[symbol] = result.data;
          }
        });
        setQuotes(newQuotes);
      } else {
        // Fallback: Try direct quote lookup (for exact symbols)
        const quoteResponse = await stockAPI.getQuote(searchQuery);
        if (quoteResponse.success && quoteResponse.data) {
          setResults([{
            symbol: quoteResponse.data.symbol,
            name: quoteResponse.data.name || quoteResponse.data.symbol,
            type: "EQUITY",
            provider: quoteResponse.data.provider,
          }]);
          setQuotes({ [quoteResponse.data.symbol]: quoteResponse.data });
        } else {
          setResults([]);
        }
      }
    } catch (error) {
      console.error("Search error:", error);
      setResults([]);
    } finally {
      setIsSearching(false);
    }
  }, [market]);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      if (query) {
        handleSearch(query);
      } else {
        setActiveTab("popular");
        setResults([]);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query, handleSearch]);

  const isInWatchlist = (symbol: string) =>
    watchlist.some((w) => w.symbol === symbol);

  const handleAddToWatchlist = (symbol: string) => {
    addToWatchlist(symbol);
  };

  const handleTrade = (symbol: string) => {
    onClose();
    router.push(`/trade?symbol=${symbol}`);
  };

  const popularStocks = [...stocks, ...crypto].slice(0, 8);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4">
      {/* Backdrop */}
      <div className="absolute inset-0 scrim" onClick={onClose} />

      {/* Modal */}
      <div role="dialog" aria-modal="true" aria-label="Search symbols" className="dialog relative w-full max-w-xl overflow-hidden">
        {/* Search Input */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-rule">
          <Search size={18} aria-hidden="true" className="text-muted shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or symbol (e.g., Apple, AAPL, Reliance)"
            aria-label="Search by name or symbol"
            className="flex-1 min-w-0 min-h-10 bg-transparent text-base text-ink placeholder:text-muted rounded-sm"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="btn btn-ghost btn-icon"
              aria-label="Clear search"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
          <kbd>Esc</kbd>
        </div>

        {/* Results */}
        <div className="max-h-[400px] overflow-auto">
          {isSearching ? (
            <div className="flex items-center justify-center py-12" role="status" aria-label="Searching">
              <div className="w-6 h-6 border-2 border-rule-2 border-t-accent rounded-full animate-spin" />
            </div>
          ) : activeTab === "search" && results.length > 0 ? (
            <div className="py-2">
              <div className="px-4 py-2">
                <span className="label">Search results</span>
              </div>
              {results.map((result) => {
                const quote = quotes[result.symbol];
                return (
                  <div
                    key={`${result.symbol}-${result.exchange || ''}`}
                    className="flex items-center gap-4 px-4 py-2.5 hover:bg-paper-3 cursor-pointer group transition-colors"
                  >
                    <div className="flex-1 min-w-0" onClick={() => handleTrade(result.symbol)}>
                      <div className="flex items-center gap-2">
                        <span className="ticker text-sm">{result.symbol}</span>
                        {result.exchangeDisplay && <span className="tag">{result.exchangeDisplay}</span>}
                        {result.type && result.type !== "EQUITY" && <span className="tag">{result.type}</span>}
                      </div>
                      <span className="text-xs text-muted line-clamp-1">{result.name}</span>
                    </div>
                    {quote && (
                      <div className="text-right tabular-nums">
                        <div className="text-sm text-ink">{formatCurrency(quote.price)}</div>
                        <div className={`text-xs ${quote.changePercent >= 0 ? "up" : "down"}`}>
                          {formatPercent(quote.changePercent)}
                        </div>
                      </div>
                    )}
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                      {!isInWatchlist(result.symbol) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAddToWatchlist(result.symbol);
                          }}
                          className="btn btn-ghost btn-icon"
                          title="Add to watchlist"
                          aria-label={`Add ${result.symbol} to watchlist`}
                        >
                          <Star size={14} aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTrade(result.symbol);
                        }}
                        className="btn btn-secondary btn-sm"
                      >
                        Trade
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : activeTab === "search" && query && results.length === 0 ? (
            <div className="empty">
              <Search size={28} aria-hidden="true" className="text-muted mb-1" />
              <span className="empty-title">No results found for &ldquo;{query}&rdquo;</span>
              <span className="text-xs text-muted">Try a different symbol or company name</span>
            </div>
          ) : (
            <div className="py-2">
              <div className="px-4 py-2">
                <span className="label">Popular</span>
              </div>
              {popularStocks.map((stock) => (
                <div
                  key={stock.symbol}
                  onClick={() => handleTrade(stock.symbol)}
                  className="flex items-center gap-4 px-4 py-2.5 hover:bg-paper-3 cursor-pointer group transition-colors"
                >
                  <TrendingUp size={16} aria-hidden="true" className="text-muted shrink-0" />
                  <div className="flex-1 min-w-0">
                    <span className="ticker text-sm">{stock.symbol}</span>
                    <span className="block text-xs text-muted truncate">{stock.name}</span>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="text-sm text-ink">{formatCurrency(stock.price)}</div>
                    <div className={`text-xs ${stock.changePercent >= 0 ? "up" : "down"}`}>
                      {formatPercent(stock.changePercent)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                      {!isInWatchlist(stock.symbol) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAddToWatchlist(stock.symbol);
                          }}
                          className="btn btn-ghost btn-icon"
                          title="Add to watchlist"
                          aria-label={`Add ${stock.symbol} to watchlist`}
                        >
                          <Star size={14} aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTrade(stock.symbol);
                        }}
                        className="btn btn-secondary btn-sm"
                      >
                        Trade
                      </button>
                    </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-2 px-4 py-2.5 border-t border-rule bg-paper">
          <span className="tag">{market === 'IN' ? 'India' : 'US'} market</span>
          <span className="text-xs text-muted">Search by name or symbol</span>
        </div>
      </div>
    </div>
  );
}
