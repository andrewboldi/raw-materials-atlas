// The web backend as the running site uses it.

import seed from "../../seed/materials.json";
import { createBackend } from "./backend";
import type { SeedFile } from "./seed";
import type { PriceFile } from "./prices";

const knowledgeSheets = import.meta.glob<string>("/materials/*.md", {
  query: "?raw",
  import: "default",
});

export const backend = createBackend({
  seed: seed as SeedFile,
  storage: typeof localStorage === "undefined" ? null : localStorage,
  now: () => new Date(),
  loadPrices: async () => {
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
