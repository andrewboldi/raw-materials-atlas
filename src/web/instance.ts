// The web backend as the running site uses it.

import seed from "../../seed/materials.json";
import { createBackend } from "./backend";
import type { SeedFile } from "./seed";
import type { PriceFile } from "./prices";

const LIVE_PRICES_URL: string | undefined = import.meta.env.VITE_PRICES_URL || undefined;

const knowledgeSheets = import.meta.glob<string>("/materials/*.md", {
  query: "?raw",
  import: "default",
});

export const backend = createBackend({
  seed: seed as SeedFile,
  storage: typeof localStorage === "undefined" ? null : localStorage,
  now: () => new Date(),
  loadPrices: async () => {
    // Live prices from the Cloudflare Worker (worker/), else the copy published with the site.
    // "no-cache" revalidates with the server, which answers 304 when nothing changed.
    if (LIVE_PRICES_URL) {
      try {
        const res = await fetch(LIVE_PRICES_URL, { cache: "no-cache" });
        if (res.ok) return (await res.json()) as PriceFile;
        console.warn(`live prices: HTTP ${res.status}; using the published copy`);
      } catch (e) {
        console.warn("live prices unavailable; using the published copy:", e);
      }
    }
    const res = await fetch(`${import.meta.env.BASE_URL}data/prices.json`, { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status} loading price data`);
    return (await res.json()) as PriceFile;
  },
  loadKnowledgeSheet: async (path) => {
    const load = knowledgeSheets[`/${path}`];
    if (!load) throw `not found: knowledge sheet: ${path}`;
    return load();
  },
});
