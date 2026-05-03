import { useAppStore } from "../store";

export function RefreshButton() {
  const isRefreshing = useAppStore((s) => s.isRefreshing);
  const triggerRefresh = useAppStore((s) => s.triggerRefresh);

  return (
    <button
      onClick={triggerRefresh}
      disabled={isRefreshing}
      className={`px-3 py-1 text-xs rounded border transition-colors ${
        isRefreshing
          ? "border-border text-muted cursor-wait"
          : "border-border text-ink hover:bg-surface-2"
      }`}
    >
      {isRefreshing ? "Refreshing…" : "Refresh Prices"}
    </button>
  );
}
