import { isTauri } from "../platform";
import { CATALOG_KEY } from "../web/backend";

/** On the website, catalog and BOM edits are kept in this browser only. */
export function LocalEditsNote() {
  if (isTauri) return null;
  const reset = () => {
    if (window.confirm("Discard your catalog and BOM edits and go back to the published data?")) {
      localStorage.removeItem(CATALOG_KEY);
      window.location.reload();
    }
  };
  return (
    <p className="px-4 sm:px-6 py-2 text-xs text-ink-dim bg-surface-2 border-b border-border">
      Your changes are saved in this browser only.{" "}
      <button onClick={reset} className="underline underline-offset-2 hover:text-ink">
        Discard my changes
      </button>
    </p>
  );
}
