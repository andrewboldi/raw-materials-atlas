import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAppStore } from "../store";
import { Breadcrumb } from "../components/Breadcrumb";
import { MaterialCard } from "../components/MaterialCard";
import { getCategoryIcon } from "../assets/materialIcons";
import type { Category } from "../types";

const CATEGORY_LABELS: Record<string, string> = {
  metals: "Metals",
  electronics: "Electronics",
  polymers: "Polymers",
  construction: "Construction",
  chemicals: "Chemicals, energy and crops",
};

export function CategoryView() {
  const { cat } = useParams<{ cat: string }>();
  const materials = useAppStore((s) => s.materials);
  const [selectedSub, setSelectedSub] = useState<string | null>(null);
  useEffect(() => setSelectedSub(null), [cat]);

  const categoryMaterials = useMemo(
    () => materials.filter((mv) => mv.material.category === cat),
    [materials, cat],
  );

  const subcategories = useMemo(() => {
    const subs = new Set<string>();
    for (const mv of categoryMaterials) {
      if (mv.material.subcategory) subs.add(mv.material.subcategory);
    }
    return Array.from(subs).sort();
  }, [categoryMaterials]);

  const filtered = useMemo(() => {
    if (!selectedSub) return categoryMaterials;
    return categoryMaterials.filter((mv) => mv.material.subcategory === selectedSub);
  }, [categoryMaterials, selectedSub]);

  if (!cat) return null;

  const label = CATEGORY_LABELS[cat] ?? cat;
  const crumbs = [
    { label: "Prices", to: "/" },
    { label },
  ];

  return (
    <div className="h-full flex">
      {/* Subcategory sidebar */}
      {subcategories.length > 1 && (
        <div className="hidden md:block w-48 border-r border-border bg-surface shrink-0 overflow-y-auto">
          <div className="p-3">
            <div className="flex items-center gap-2 mb-3">
              <img
                src={getCategoryIcon(cat as Category)}
                alt=""
                className="w-6 h-6 icon-ink"
              />
              <span className="text-xs font-semibold text-muted">
                {label}
              </span>
            </div>
            <button
              onClick={() => setSelectedSub(null)}
              className={`block w-full text-left px-2 py-1.5 text-xs rounded transition-colors cursor-pointer ${
                selectedSub === null
                  ? "bg-surface-2 text-ink font-medium"
                  : "text-muted hover:text-ink hover:bg-surface-2"
              }`}
            >
              All ({categoryMaterials.length})
            </button>
            {subcategories.map((sub) => {
              const count = categoryMaterials.filter(
                (mv) => mv.material.subcategory === sub,
              ).length;
              return (
                <button
                  key={sub}
                  onClick={() => setSelectedSub(sub === selectedSub ? null : sub)}
                  className={`block w-full text-left px-2 py-1.5 text-xs rounded transition-colors cursor-pointer capitalize ${
                    selectedSub === sub
                      ? "bg-surface-2 text-ink font-medium"
                      : "text-muted hover:text-ink hover:bg-surface-2"
                  }`}
                >
                  {sub.replace(/-/g, " ")} ({count})
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main grid */}
      <div className="flex-1 overflow-y-auto">
        <div className="px-4 py-3 border-b border-border">
          <Breadcrumb crumbs={crumbs} />
          <nav className="flex flex-wrap gap-1 mt-3" aria-label="Categories">
            {Object.entries(CATEGORY_LABELS).map(([key, name]) => (
              <Link
                key={key}
                to={`/category/${key}`}
                className={`px-2.5 py-1 text-sm rounded-[3px] border transition-colors ${
                  key === cat ? "border-ink bg-ink text-surface" : "border-border text-ink-dim hover:border-ink"
                }`}
              >
                {name}
              </Link>
            ))}
          </nav>
          <h2 className="font-expanded text-2xl font-bold mt-4">{label}</h2>
          <p className="text-xs text-muted mt-0.5">
            {filtered.length} material{filtered.length !== 1 ? "s" : ""}
            {selectedSub && ` in ${selectedSub.replace(/-/g, " ")}`}
          </p>
        </div>
        <div className="p-4 grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2">
          {filtered.map((mv) => (
            <MaterialCard key={mv.material.id} view={mv} />
          ))}
          {filtered.length === 0 && (
            <div className="col-span-2 py-12 text-center text-muted text-sm">
              No materials in this category
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
