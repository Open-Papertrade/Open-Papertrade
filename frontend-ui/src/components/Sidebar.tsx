"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  TrendingUp,
  Wallet,
  Repeat,
  History,
  Star,
  Trophy,
  Users,
  Settings,
  LogOut,
  FileBarChart,
  FlaskConical,
  Brain,
  Copy,
  CandlestickChart,
  FileSearch,
  Menu,
} from "lucide-react";
import { usePortfolio } from "@/context/PortfolioContext";
import { useAuth } from "@/context/AuthContext";
import { API_HOST } from "@/lib/api";

const navItems = [
  { icon: <LayoutDashboard size={17} />, label: "Dashboard", href: "/" },
  { icon: <TrendingUp size={17} />, label: "Markets", href: "/markets" },
  { icon: <CandlestickChart size={17} />, label: "Charts", href: "/chart" },
  { icon: <Wallet size={17} />, label: "Portfolio", href: "/portfolio" },
  { icon: <Repeat size={17} />, label: "Trade", href: "/trade" },
  { icon: <History size={17} />, label: "History", href: "/history" },
  { icon: <Star size={17} />, label: "Watchlist", href: "/watchlist" },
  { icon: <FileBarChart size={17} />, label: "Reports", href: "/reports" },
  { icon: <FlaskConical size={17} />, label: "Backtesting", href: "/backtesting" },
  { icon: <Brain size={17} />, label: "AI Coach", href: "/coaching" },
  { icon: <FileSearch size={17} />, label: "Filings Research", href: "/filings" },
  { icon: <Copy size={17} />, label: "Copy Trading", href: "/copy-trading" },
  { icon: <Trophy size={17} />, label: "Leaderboard", href: "/leaderboard" },
  { icon: <Users size={17} />, label: "Friends", href: "/friends" },
  { icon: <Settings size={17} />, label: "Account", href: "/account" },
];

function NavLink({ href, icon, label, active }: { href: string; icon: ReactNode; label: string; active: boolean }) {
  return (
    <Link href={href} className="nav-link" aria-current={active ? "page" : undefined}>
      {icon}
      <span>{label}</span>
    </Link>
  );
}

function Wordmark() {
  return (
    <Link href="/" aria-label="Open Papertrade, dashboard" className="flex items-center gap-2 shrink-0 rounded-sm">
      <img src="/logo.png" alt="" width={28} height={28} className="shrink-0" />
      <span className="wordmark">
        OPEN <span className="wordmark-accent">PAPERTRADE</span>
      </span>
    </Link>
  );
}

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = usePortfolio();
  const { logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    router.push("/login");
  };

  // Match whole path segments, so /trader/... does not light up Trade.
  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  const links = navItems.map((item) => (
    <NavLink key={item.href} href={item.href} icon={item.icon} label={item.label} active={isActive(item.href)} />
  ));

  const account = (
    <div className="flex items-center gap-2 pt-3 border-t border-rule shrink-0">
      <Link href="/account" className="flex items-center gap-3 flex-1 min-w-0 rounded-md p-1 -m-1 hover:bg-paper-3 transition-colors">
        {user.avatarUrl ? (
          <img
            src={user.avatarUrl.startsWith("http") ? user.avatarUrl : `${API_HOST}${user.avatarUrl}`}
            alt={user.name}
            width={32}
            height={32}
            className="w-8 h-8 rounded-full object-cover shrink-0"
          />
        ) : (
          <span className="avatar w-8 h-8" aria-hidden="true">{user.initials}</span>
        )}
        <span className="flex flex-col flex-1 min-w-0">
          <span className="text-sm font-medium text-ink truncate">{user.name}</span>
          <span className="text-xs text-muted truncate">{user.email}</span>
        </span>
      </Link>
      <button
        type="button"
        onClick={handleLogout}
        title="Sign out"
        aria-label="Sign out"
        className="btn btn-ghost btn-icon hover:text-down"
      >
        <LogOut size={16} />
      </button>
    </div>
  );

  return (
    <>
      {/* Desktop: the sidebar. Under 60rem it gives way to the bar below. */}
      <aside className="sidebar">
        <div className="px-2">
          <Wordmark />
        </div>
        <nav aria-label="Main" className="nav-list flex-1 min-h-0 overflow-y-auto">
          {links}
        </nav>
        {account}
      </aside>

      {/* Phone and narrow windows: a top bar with the same destinations behind a disclosure. */}
      <header className="mobile-bar">
        <Wordmark />
        <details className="mobile-menu">
          <summary>
            <Menu size={18} aria-hidden="true" />
            Menu
          </summary>
          <div className="mobile-menu-panel">
            <nav aria-label="Main" className="nav-list mb-4">
              {links}
            </nav>
            {account}
          </div>
        </details>
      </header>
    </>
  );
}
