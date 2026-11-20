"use client";

import { useState, useEffect, ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search, Plus, Download } from "lucide-react";
import ConnectionStatus from "./ConnectionStatus";
import SearchModal from "./SearchModal";
import QuickSettings from "./QuickSettings";

interface PageHeaderProps {
  title: string;
  subtitle: string;
  primaryButtonText?: string;
  primaryButtonIcon?: "plus" | "download";
  onPrimaryClick?: () => void;
  extraActions?: ReactNode;
}

export default function PageHeader({
  title,
  subtitle,
  primaryButtonText = "New Trade",
  primaryButtonIcon = "plus",
  onPrimaryClick,
  extraActions,
}: PageHeaderProps) {
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const pathname = usePathname();

  // Handle keyboard shortcut (Cmd+K or Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setIsSearchOpen(true);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <h1 className="page-title">{title}</h1>
            <ConnectionStatus />
          </div>
          <p className="page-sub">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <QuickSettings />
          <span className="w-px h-6 bg-rule mx-1 max-[60rem]:hidden" aria-hidden="true" />
          {extraActions}
          {/* Search: Ctrl+K or Cmd+K opens it on any platform */}
          <button
            type="button"
            onClick={() => setIsSearchOpen(true)}
            className="btn btn-secondary text-muted"
          >
            <Search size={15} aria-hidden="true" />
            <span className="font-medium">Search…</span>
            <kbd className="ml-3">Ctrl K</kbd>
          </button>
          {/* Pages that pass no handler get the dashboard's behaviour: New Trade opens /trade, as a
              secondary so it never competes with the page's own primary. On /trade itself the order
              ticket is the action, so the header adds none. */}
          {onPrimaryClick ? (
            <button type="button" onClick={onPrimaryClick} className="btn btn-primary">
              {primaryButtonIcon === "plus" ? (
                <Plus size={16} aria-hidden="true" />
              ) : (
                <Download size={16} aria-hidden="true" />
              )}
              {primaryButtonText}
            </button>
          ) : pathname.startsWith("/trade") && !pathname.startsWith("/trader") ? null : (
            <Link href="/trade" className="btn btn-secondary">
              {primaryButtonIcon === "plus" ? (
                <Plus size={16} aria-hidden="true" />
              ) : (
                <Download size={16} aria-hidden="true" />
              )}
              {primaryButtonText}
            </Link>
          )}
        </div>
      </header>

      {/* Search Modal */}
      <SearchModal isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
    </>
  );
}
