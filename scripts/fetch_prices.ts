// Fetches prices for every active material in seed/materials.json and writes
// the price file the website loads. Run by .github/workflows/pages.yml.
//
//   node scripts/fetch_prices.ts --out public/data/prices.json [--previous FILE]...
//
// History is merged over data/baseline-prices.json and each --previous file
// (normally the currently published one), so a material whose fetch fails
// keeps its last good series and is flagged as failed.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { materialFromSeed, type SeedFile } from "../src/web/seed.ts";
import { refreshPrices, type PriceFile } from "../src/web/prices.ts";

const { values } = parseArgs({
  options: {
    out: { type: "string" },
    previous: { type: "string", multiple: true },
  },
});
if (!values.out) {
  console.error("usage: node scripts/fetch_prices.ts --out FILE [--previous FILE]...");
  process.exit(2);
}

function readPriceFile(path: string): PriceFile[] {
  if (!existsSync(path)) return [];
  try {
    const f = JSON.parse(readFileSync(path, "utf8"));
    if (f?.version === 1 && f.series) return [f as PriceFile];
  } catch {
    // fall through
  }
  console.warn(`ignoring ${path}: not a price file`);
  return [];
}

const seed = JSON.parse(readFileSync("seed/materials.json", "utf8")) as SeedFile;
const priors = ["data/baseline-prices.json", ...(values.previous ?? [])].flatMap(readPriceFile);

const file = await refreshPrices(
  seed.materials.map(materialFromSeed),
  priors,
  {
    fetch: (url, init) => fetch(url, init),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  },
  () => new Date(),
);

mkdirSync(dirname(values.out), { recursive: true });
writeFileSync(values.out, JSON.stringify(file));

const summary = file.summary!;
const warn = process.env.GITHUB_ACTIONS ? "::warning::" : "WARNING: ";
for (const o of summary.outcomes) {
  if (!o.ok) console.log(`${warn}${o.material_id} not refreshed: ${o.error}`);
}
const priced = Object.values(file.series).filter((s) => s.length > 0).length;
console.log(
  `${summary.ok}/${summary.total} materials refreshed; ${priced} have price history -> ${values.out}`,
);
