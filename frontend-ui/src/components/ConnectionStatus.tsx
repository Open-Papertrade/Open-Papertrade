"use client";

import { RefreshCw } from "lucide-react";
import { usePortfolio } from "@/context/PortfolioContext";
import { formatTime } from "@/lib/utils";

export default function ConnectionStatus() {
  const { isLoading, error, lastUpdated, refreshPrices } = usePortfolio();

  return (
    <div className="flex items-center gap-1">
      <span role="status" className={`text-xs font-medium ${error ? "text-down" : "text-muted"}`}>
        {error
          ? "Offline"
          : isLoading
          ? "Updating..."
          : lastUpdated
          ? `Updated ${formatTime(lastUpdated)}`
          : "Live"}
      </span>
      <button
        type="button"
        onClick={() => refreshPrices()}
        disabled={isLoading}
        className="btn btn-ghost btn-icon"
        title="Refresh prices"
        aria-label="Refresh prices"
      >
        <RefreshCw size={14} aria-hidden="true" className={isLoading ? "animate-spin" : ""} />
      </button>
    </div>
  );
}
