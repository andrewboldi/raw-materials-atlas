import { useEffect } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import { useAppStore } from "./store";
import { Dashboard } from "./pages/Dashboard";
import { BomTemplates } from "./pages/BomTemplates";
import { Catalog } from "./pages/Catalog";
import { MaterialDetail } from "./pages/MaterialDetail";
import { CategoryView } from "./pages/CategoryView";
import { SearchBar } from "./components/SearchBar";
import { isTauri } from "./platform";
import { CATALOG_KEY } from "./web/backend";

const navLinks = [
  { to: "/", label: "Dashboard" },
  { to: "/category/metals", label: "Browse" },
  { to: "/bom", label: "BOMs" },
  { to: "/admin", label: "Admin" },
] as const;

export function App() {
  const loadMaterials = useAppStore((s) => s.loadMaterials);
  const loadTags = useAppStore((s) => s.loadTags);

  useEffect(() => {
    loadTags();
    loadMaterials();
  }, [loadTags, loadMaterials]);

  return (
    <div className="h-full flex flex-col bg-background text-ink">
      <nav className="flex items-center gap-1 px-4 py-1 bg-surface border-b border-border text-sm shrink-0">
        {navLinks.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.to === "/"}
            className={({ isActive }) =>
              `px-3 py-1 rounded transition-colors ${
                isActive
                  ? "bg-surface-2 text-ink font-medium"
                  : "text-muted hover:text-ink hover:bg-surface-2"
              }`
            }
          >
            {link.label}
          </NavLink>
        ))}
        <div className="flex-1" />
        {!isTauri && <WebEditsNote />}
        <SearchBar />
      </nav>
      <div className="flex-1 overflow-hidden">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/category/:cat" element={<CategoryView />} />
          <Route path="/material/:id" element={<MaterialDetail />} />
          <Route path="/bom" element={<BomTemplates />} />
          <Route path="/admin" element={<Catalog />} />
        </Routes>
      </div>
    </div>
  );
}

/** On the website, catalog and BOM edits live in this browser's storage. */
function WebEditsNote() {
  const reset = () => {
    if (window.confirm("Discard your catalog and BOM edits and restore the published data?")) {
      localStorage.removeItem(CATALOG_KEY);
      window.location.reload();
    }
  };
  return (
    <span className="mr-3 text-xxs text-muted">
      Edits are saved in this browser only ·{" "}
      <button onClick={reset} className="underline hover:text-ink">
        reset
      </button>
    </span>
  );
}
