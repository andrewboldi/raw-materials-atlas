import { useEffect, useState } from "react";
import { Link, NavLink, Route, Routes } from "react-router-dom";
import { useAppStore } from "./store";
import { Dashboard } from "./pages/Dashboard";
import { BomTemplates } from "./pages/BomTemplates";
import { Catalog } from "./pages/Catalog";
import { MaterialDetail } from "./pages/MaterialDetail";
import { CategoryView } from "./pages/CategoryView";
import { SearchBar } from "./components/SearchBar";
import { isTauri } from "./platform";

const navLinks = [
  { to: "/", label: "Prices" },
  { to: "/category/metals", label: "Browse" },
  { to: "/bom", label: "BOMs" },
  { to: "/admin", label: "Edit catalog" },
] as const;

/** How often the open page checks for new prices. */
const POLL_MS = 60_000;

export function App() {
  const loadTags = useAppStore((s) => s.loadTags);
  const pollPrices = useAppStore((s) => s.pollPrices);

  useEffect(() => {
    loadTags();
    pollPrices(); // the first poll is also the first load
    const timer = window.setInterval(pollPrices, POLL_MS);
    return () => window.clearInterval(timer);
  }, [loadTags, pollPrices]);

  return (
    <div className="h-full flex flex-col bg-background text-ink">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 sm:px-6 py-2.5 bg-surface border-b border-border shrink-0">
        <Link to="/" className="font-expanded font-extrabold text-[1.0625rem] tracking-tight whitespace-nowrap">
          Raw Materials Atlas
        </Link>
        <nav className="flex items-center gap-1 text-sm">
          {navLinks.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.to === "/"}
              className={({ isActive }) =>
                `px-2.5 py-1 rounded-[3px] transition-colors ${
                  isActive ? "bg-ink text-surface" : "text-ink-dim hover:text-ink hover:bg-surface-2"
                }`
              }
            >
              {link.label}
            </NavLink>
          ))}
        </nav>
        <div className="flex-1" />
        <SearchBar />
        <LiveStatus />
      </header>
      <main className="flex-1 overflow-hidden">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/category/:cat" element={<CategoryView />} />
          <Route path="/material/:id" element={<MaterialDetail />} />
          <Route path="/bom" element={<BomTemplates />} />
          <Route path="/admin" element={<Catalog />} />
        </Routes>
      </main>
    </div>
  );
}

/** When prices last changed; the desktop app can also fetch on demand. */
function LiveStatus() {
  const updatedAt = useAppStore((s) => s.pricesUpdatedAt);
  const isRefreshing = useAppStore((s) => s.isRefreshing);
  const triggerRefresh = useAppStore((s) => s.triggerRefresh);
  const now = useNow(30_000);

  const ageMin = updatedAt ? Math.max(0, Math.round((now - Date.parse(updatedAt)) / 60_000)) : null;
  const fresh = ageMin !== null && ageMin <= 30;
  const label =
    ageMin === null
      ? "Checking prices…"
      : `Updated ${ageMin === 0 ? "just now" : ageMin < 120 ? `${ageMin} min ago` : ageMin < 48 * 60 ? `${Math.round(ageMin / 60)} h ago` : `${Math.round(ageMin / 1440)} days ago`}`;

  return (
    <div className="flex items-center gap-2 text-xs text-ink-dim whitespace-nowrap">
      <span
        className={`w-2 h-2 rounded-full ${fresh ? "bg-verdigris" : "bg-muted"}`}
        aria-hidden
      />
      <span title={updatedAt ? new Date(updatedAt).toLocaleString() : undefined}>{label}</span>
      {isTauri && (
        <button
          onClick={triggerRefresh}
          disabled={isRefreshing}
          className="ml-1 px-2 py-0.5 rounded-[3px] border border-border text-ink hover:bg-surface-2 disabled:text-muted disabled:cursor-wait"
        >
          {isRefreshing ? "Refreshing…" : "Refresh"}
        </button>
      )}
    </div>
  );
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}
