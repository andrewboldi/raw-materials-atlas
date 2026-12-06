import { describe, expect, it } from "vitest";
import { liveStatus } from "../../src/liveStatus";
import type { MaterialView } from "../../src/types";
import { materialFromSeed } from "../../src/web/seed";

function view(id: string, source: "yahoo" | "static", ok: boolean): MaterialView {
  return {
    material: materialFromSeed({ id, name: id, category: "metals", unit: "lb", source_type: source, source_config: {} }),
    current_price: 1,
    current_observed_at: "2026-12-04",
    change_pct_1d: null,
    z_score_1y: null,
    history_points: 1,
    last_refresh_at: "2026-12-05T15:00:00Z",
    last_refresh_ok: ok,
    last_refresh_error: ok ? null : "http 429",
    tags: [],
  };
}

const NOW = Date.parse("2026-12-05T15:05:00Z");

describe("liveStatus", () => {
  it("says prices were not updated when a fresh check got none, however recent", () => {
    const s = liveStatus("2026-12-05T15:04:00Z", [view("cu", "yahoo", false), view("au", "yahoo", false), view("lumber", "static", true)], NOW);
    expect(s.tone).toBe("failed");
    expect(s.label).toBe("Prices not updated, checked 1 min ago");
  });

  it("is fresh within 30 minutes of a check that got prices", () => {
    expect(liveStatus("2026-12-05T15:05:00Z", [view("cu", "yahoo", true)], NOW)).toEqual({
      tone: "fresh",
      label: "Updated just now",
    });
  });

  it("counts the materials a partly successful check missed", () => {
    const s = liveStatus("2026-12-05T14:50:00Z", [view("cu", "yahoo", true), view("au", "yahoo", false)], NOW);
    expect(s).toEqual({ tone: "fresh", label: "Updated 15 min ago, 1 not updated" });
  });

  it("goes stale after 30 minutes", () => {
    const s = liveStatus("2026-12-05T12:05:00Z", [view("cu", "yahoo", true)], NOW);
    expect(s).toEqual({ tone: "stale", label: "Updated 3 h ago" });
  });

  it("waits for the first check", () => {
    expect(liveStatus(null, [], NOW).label).toBe("Checking prices…");
  });
});
