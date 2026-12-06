import { useMemo } from "react";
import { useAppStore } from "../store";
import { isMarketPriced, type Category, type MaterialView } from "../types";
import { TagFilter } from "../components/TagFilter";
import { HEAT, MaterialTile } from "../components/MaterialTile";

const BLOCKS: { category: Category; title: string }[] = [
  { category: "metals", title: "Metals" },
  { category: "electronics", title: "Electronics" },
  { category: "polymers", title: "Polymers" },
  { category: "construction", title: "Construction" },
  { category: "chemicals", title: "Chemicals, energy and crops" },
];

export function Dashboard() {
  const materials = useAppStore((s) => s.materials);
  const activeTagFilters = useAppStore((s) => s.activeTagFilters);

  const filtered = useMemo(() => {
    if (activeTagFilters.size === 0) return materials;
    return materials.filter((mv) => mv.tags.some((t) => activeTagFilters.has(t)));
  }, [materials, activeTagFilters]);

  const byCategory = useMemo(() => {
    const groups = new Map<Category, MaterialView[]>();
    for (const mv of filtered) {
      const list = groups.get(mv.material.category) ?? [];
      list.push(mv);
      groups.set(mv.material.category, list);
    }
    return groups;
  }, [filtered]);

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-[118rem] mx-auto px-4 sm:px-6 pt-5 pb-8">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <p className="text-sm text-ink-dim max-w-xl">
            {materials.length} raw materials, priced in US dollars per unit. Color shows where
            today's market price sits against its past year.
          </p>
          <Legend />
        </div>

        <div className="mt-4">
          <TagFilter />
        </div>

        {materials.length === 0 && (
          <p className="mt-16 text-sm text-muted">Loading prices…</p>
        )}

        {BLOCKS.map(({ category, title }) => {
          const views = byCategory.get(category);
          if (!views?.length) return null;
          return (
            <section key={category} className="mt-6">
              <h2 className="font-expanded text-[0.9375rem] font-semibold mb-2">
                {title} <span className="font-sans font-normal text-muted text-sm">{views.length}</span>
              </h2>
              <div className="grid gap-1 grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))]">
                {views.map((mv) => (
                  <MaterialTile key={mv.material.id} view={mv} />
                ))}
              </div>
            </section>
          );
        })}

        {filtered.length === 0 && materials.length > 0 && (
          <p className="mt-10 text-sm text-muted">No materials have the selected tags.</p>
        )}

        <MarketStatus materials={materials} />
      </div>
    </div>
  );
}

function Legend() {
  const steps = ["strong_cheap", "cheap", "neutral", "expensive", "strong_expensive"] as const;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-ink-dim">
      <div className="flex items-center gap-2">
        <span>Cheaper than usual</span>
        <span className="flex gap-0.5" aria-hidden>
          {steps.map((s) => (
            <span key={s} className={`w-6 h-3.5 rounded-[2px] border ${HEAT[s]}`} />
          ))}
        </span>
        <span>Pricier than usual</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="w-6 h-3.5 rounded-[2px] border border-dashed border-border" aria-hidden />
        <span>Reference price, not market-traded</span>
      </div>
    </div>
  );
}

/** States how old the market data is, and how many materials failed to update. */
function MarketStatus({ materials }: { materials: MaterialView[] }) {
  const market = materials.filter(isMarketPriced);
  if (market.length === 0) return null;
  const latest = market
    .map((m) => m.current_observed_at)
    .filter((d): d is string => d !== null)
    .sort()
    .at(-1);
  const failed = market.filter((m) => !m.last_refresh_ok).length;
  const unpriced = market.filter((m) => m.current_price === null).length;
  return (
    <p className="mt-8 text-xs text-muted max-w-3xl">
      {latest
        ? `Market prices are daily closes, the latest from ${formatDay(latest)}.`
        : "No market prices yet."}{" "}
      {failed > 0 &&
        `${failed} of ${market.length} market-traded materials couldn't be updated in the last check and show their last known price, marked with a red dot.`}{" "}
      {unpriced > 0 && `${unpriced} have no price yet.`}
    </p>
  );
}

function formatDay(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}
