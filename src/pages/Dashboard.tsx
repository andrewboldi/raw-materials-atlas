import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "../store";
import {
  categoryColumn,
  COLUMN_HEADERS,
  type ColumnGroup,
  type MaterialView,
} from "../types";
import { MaterialRow } from "../components/MaterialRow";
import { TagFilter } from "../components/TagFilter";
import { RefreshButton } from "../components/RefreshButton";
import { getLastRefreshTime } from "../api";

export function Dashboard() {
  const materials = useAppStore((s) => s.materials);
  const activeTagFilters = useAppStore((s) => s.activeTagFilters);
  const isRefreshing = useAppStore((s) => s.isRefreshing);

  const pricedCount = useMemo(
    () => materials.filter((m) => m.current_price !== null).length,
    [materials],
  );

  const filtered = useMemo(() => {
    if (activeTagFilters.size === 0) return materials;
    return materials.filter((mv) =>
      mv.tags.some((t) => activeTagFilters.has(t)),
    );
  }, [materials, activeTagFilters]);

  const columns = useMemo(() => {
    const cols: Record<ColumnGroup, MaterialView[]> = { 0: [], 1: [], 2: [] };
    for (const mv of filtered) {
      const col = categoryColumn(mv.material.category);
      cols[col].push(mv);
    }
    return cols;
  }, [filtered]);

  return (
    <>
      <header className="flex items-center justify-between px-4 py-2 border-b border-border shrink-0">
        <h1 className="text-lg font-semibold tracking-tight">
          Raw Materials Atlas
        </h1>
        <div className="flex items-center gap-3">
          <TagFilter />
          <RefreshButton />
        </div>
      </header>

      {isRefreshing && pricedCount < materials.length && (
        <div className="px-4 py-1.5 bg-surface-2 border-b border-border text-xs text-muted shrink-0">
          Loading prices… {pricedCount}/{materials.length} loaded
        </div>
      )}

      <div className="flex-1 grid grid-cols-3 gap-0 min-h-0">
        {([0, 1, 2] as ColumnGroup[]).map((col) => (
          <div
            key={col}
            className={`flex flex-col min-h-0 ${col < 2 ? "border-r border-border" : ""}`}
          >
            <div className="px-3 py-1.5 text-xxs font-semibold uppercase tracking-widest text-muted bg-surface border-b border-border shrink-0">
              {COLUMN_HEADERS[col]}
            </div>

            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-surface-2 z-10">
                  <tr className="text-left text-xxs text-muted uppercase tracking-wider">
                    <th className="pl-3 pr-1 py-1 font-medium">Material</th>
                    <th className="px-1 py-1 font-medium text-right">Price</th>
                    <th className="px-1 py-1 font-medium text-right">Unit</th>
                    <th className="pr-3 pl-1 py-1 font-medium text-right">Δ</th>
                  </tr>
                </thead>
                <tbody>
                  {columns[col].map((mv) => (
                    <MaterialRow key={mv.material.id} view={mv} />
                  ))}
                  {columns[col].length === 0 && (
                    <tr>
                      <td
                        colSpan={4}
                        className="py-8 text-center text-muted text-xxs"
                      >
                        No materials in this column
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>

      <footer className="flex items-center justify-between px-4 py-1 border-t border-border text-xxs text-muted shrink-0">
        <span>
          {filtered.length} material{filtered.length !== 1 ? "s" : ""}
          {activeTagFilters.size > 0 &&
            ` (filtered from ${materials.length})`}
        </span>
        <LastRefreshLabel />
      </footer>
    </>
  );
}

function LastRefreshLabel() {
  const summary = useAppStore((s) => s.lastRefreshSummary);
  const materials = useAppStore((s) => s.materials);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  useEffect(() => {
    if (!summary) getLastRefreshTime().then(setCheckedAt).catch(() => {});
  }, [summary]);
  if (!summary) {
    // When prices were last checked can be much later than the newest market
    // data (e.g. when the source refuses requests), so show both.
    const marketDates = materials
      .filter((m) => m.material.source_type !== "static" && m.current_observed_at)
      .map((m) => m.current_observed_at!)
      .sort();
    const failed = materials.filter((m) => !m.last_refresh_ok).length;
    const parts = [
      checkedAt && `Prices checked ${new Date(checkedAt).toLocaleString()}`,
      marketDates.length > 0 && `market data through ${marketDates[marketDates.length - 1]}`,
      failed > 0 && `${failed} not refreshed`,
    ].filter(Boolean);
    return <span>{parts.length > 0 ? parts.join(" · ") : "No refresh yet"}</span>;
  }
  const t = new Date(summary.finished_at);
  return (
    <span>
      Last refresh: {t.toLocaleTimeString()} — {summary.ok}/{summary.total} ok
    </span>
  );
}
