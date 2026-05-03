import { useEffect } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import { useAppStore } from "./store";
import { Dashboard } from "./pages/Dashboard";
import { BomTemplates } from "./pages/BomTemplates";
import { Catalog } from "./pages/Catalog";
import { DetailModal } from "./components/DetailModal";

const navLinks = [
  { to: "/", label: "Dashboard" },
  { to: "/bom", label: "BOMs" },
  { to: "/catalog", label: "Catalog" },
] as const;

export function App() {
  const loadMaterials = useAppStore((s) => s.loadMaterials);
  const loadTags = useAppStore((s) => s.loadTags);
  const selectedId = useAppStore((s) => s.selectedMaterialId);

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
      </nav>
      <div className="flex-1 overflow-hidden">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/bom" element={<BomTemplates />} />
          <Route path="/catalog" element={<Catalog />} />
        </Routes>
      </div>
      {selectedId && <DetailModal materialId={selectedId} />}
    </div>
  );
}
