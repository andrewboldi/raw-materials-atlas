import { isMarketPriced, type MaterialView } from "./types";

export interface LiveStatus {
  /** fresh: checked within 30 min and prices came in; stale: older; failed: the last check got no prices. */
  tone: "fresh" | "stale" | "failed";
  label: string;
}

function ago(minutes: number): string {
  if (minutes === 0) return "just now";
  if (minutes < 120) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
}

/**
 * The header's freshness line. `checkedAt` is when prices were last checked at
 * their source, which says nothing about whether the check succeeded; the
 * market materials' last refresh results say that.
 */
export function liveStatus(checkedAt: string | null, materials: MaterialView[], now: number): LiveStatus {
  if (!checkedAt) return { tone: "stale", label: "Checking prices…" };
  const minutes = Math.max(0, Math.round((now - Date.parse(checkedAt)) / 60_000));
  const market = materials.filter(isMarketPriced);
  const failed = market.filter((m) => !m.last_refresh_ok).length;
  if (market.length > 0 && failed === market.length) {
    return { tone: "failed", label: `Prices not updated, checked ${ago(minutes)}` };
  }
  const tone = minutes <= 30 ? "fresh" : "stale";
  return {
    tone,
    label: failed > 0 ? `Updated ${ago(minutes)}, ${failed} not updated` : `Updated ${ago(minutes)}`,
  };
}
