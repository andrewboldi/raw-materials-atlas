import { useAppStore } from "../store";

export function TagFilter() {
  const tags = useAppStore((s) => s.tags);
  const activeFilters = useAppStore((s) => s.activeTagFilters);
  const toggle = useAppStore((s) => s.toggleTagFilter);
  const clear = useAppStore((s) => s.clearTagFilters);

  if (tags.length === 0) return null;

  return (
    <div className="flex items-center gap-1 flex-wrap">
      {activeFilters.size > 0 && (
        <button
          onClick={clear}
          className="px-2 py-0.5 text-xxs rounded bg-surface-2 text-muted hover:text-ink transition-colors border border-border"
        >
          Clear
        </button>
      )}
      {tags.map((tag) => {
        const active = activeFilters.has(tag.id);
        return (
          <button
            key={tag.id}
            onClick={() => toggle(tag.id)}
            className={`px-2 py-0.5 text-xxs rounded transition-colors border ${
              active
                ? "border-current font-semibold"
                : "border-transparent text-muted hover:text-ink"
            }`}
            style={active ? { color: tag.color } : undefined}
          >
            {tag.label}
          </button>
        );
      })}
    </div>
  );
}
