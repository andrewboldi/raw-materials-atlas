import { useAppStore } from "../store";

export function TagFilter() {
  const tags = useAppStore((s) => s.tags);
  const activeFilters = useAppStore((s) => s.activeTagFilters);
  const toggle = useAppStore((s) => s.toggleTagFilter);
  const clear = useAppStore((s) => s.clearTagFilters);

  if (tags.length === 0) return null;

  return (
    <div className="flex items-center gap-1 flex-wrap text-xs">
      <span className="mr-1 text-muted">Show only</span>
      {tags.map((tag) => {
        const active = activeFilters.has(tag.id);
        return (
          <button
            key={tag.id}
            onClick={() => toggle(tag.id)}
            aria-pressed={active}
            className={`px-2 py-0.5 rounded-[3px] border transition-colors ${
              active
                ? "bg-ink border-ink text-surface"
                : "bg-surface border-border text-ink-dim hover:border-ink hover:text-ink"
            }`}
          >
            {tag.label}
          </button>
        );
      })}
      {activeFilters.size > 0 && (
        <button onClick={clear} className="ml-1 px-1 text-ink-dim underline underline-offset-2 hover:text-ink">
          Show all
        </button>
      )}
    </div>
  );
}
