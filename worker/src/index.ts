// Cloudflare Worker behind the website's live prices.
//
// A cron run (wrangler.toml) refreshes the market-traded materials that were
// refreshed longest ago, a few per run, from Yahoo Finance, and saves each
// material's history and last result as one D1 row. GET /prices assembles
// the price file the website reads from those rows, with CORS and an ETag,
// so a poll that finds nothing new gets a body-less 304.
//
// Workers Free allows 10 ms of CPU per run (and stops a Worker that keeps
// going over), so a run handles a small batch and never parses the whole
// history. A run that is stopped writes nothing, so its materials stay the
// stalest and the next run retries them.

import {
  YAHOO_HEADERS,
  parseYahooChart,
  refreshPrices,
  utcDate,
  yahooUrl,
  type NetDeps,
  type PriceFile,
  type PriceTuple,
} from "../../src/web/prices";
import { materialFromSeed, type SeedFile } from "../../src/web/seed";
import type { Material } from "../../src/types";
import seedJson from "../../seed/materials.json";
import type { D1Database, ExecutionContext } from "./d1";

export interface Env {
  DB: D1Database;
  /** Bearer token for POST /refresh and GET /probe (`wrangler secret put REFRESH_TOKEN`). */
  REFRESH_TOKEN?: string;
}

/**
 * Materials refreshed per run. With a run every 2 minutes, 3 covers all 19
 * about every 14 minutes. Measured on Cloudflare (2026-12-06), a run of 3
 * typically uses about 6 ms of CPU; 7 used 10-19 ms.
 */
export const BATCH_SIZE = 3;
/** A series this long already holds most of a year; later runs fetch only what's missing. */
const FULL_HISTORY_POINTS = 200;
const RUN_LOG_DAYS = 30;
/** Workers Free allows 50 subrequests per invocation; a run stops fetching well before that. */
const MAX_FETCHES_PER_RUN = 40;

const CORS = { "Access-Control-Allow-Origin": "*" };

interface SeriesRow {
  material_id: string;
  tuples: string;
  refreshed_at: string;
  ok: number;
  price_usd: number | null;
  error: string | null;
}

/** The shortest Yahoo range that reaches back to the last stored close; undefined = the configured (full) range. */
export function rangeFor(series: PriceTuple[] | undefined, today: string): string | undefined {
  if (!series || series.length < FULL_HISTORY_POINTS) return undefined;
  const last = series[series.length - 1][0];
  const days = (Date.parse(today) - Date.parse(last)) / 86_400_000;
  if (days <= 4) return "5d";
  if (days <= 28) return "1mo";
  if (days <= 88) return "3mo";
  if (days <= 180) return "6mo";
  return undefined;
}

/** Every active Yahoo-priced material in the catalog. */
export function marketMaterials(): Material[] {
  return (seedJson as unknown as SeedFile).materials
    .map(materialFromSeed)
    .filter((m) => m.source_type === "yahoo" && m.is_active);
}

/** The `count` materials refreshed longest ago, never-refreshed first, catalog order on ties. */
export function pickBatch(materials: Material[], refreshedAt: Map<string, string>, count: number): Material[] {
  return [...materials]
    .sort((a, b) => {
      const x = refreshedAt.get(a.id) ?? "";
      const y = refreshedAt.get(b.id) ?? "";
      return x < y ? -1 : x > y ? 1 : 0;
    })
    .slice(0, count);
}

/** Fails every fetch after the first `max`; fetchYahoo doesn't retry that error, so the run winds down. */
function budgeted(net: NetDeps, max: number): NetDeps {
  let used = 0;
  return {
    ...net,
    fetch: (url, init) =>
      ++used > max
        ? Promise.reject(new Error(`skipped: this run used its request budget (${max})`))
        : net.fetch(url, init),
  };
}

/** One run: refresh the stalest batch and save its rows. A material with no row yet gets a year of history. */
export async function runRefresh(
  env: Env,
  net: NetDeps,
  now: () => Date,
  batchSize = BATCH_SIZE,
): Promise<PriceFile> {
  const { results: times } = await env.DB.prepare("SELECT material_id, refreshed_at FROM series").all<{
    material_id: string;
    refreshed_at: string;
  }>();
  const batch = pickBatch(
    marketMaterials(),
    new Map(times.map((t) => [t.material_id, t.refreshed_at])),
    batchSize,
  );
  const ids = batch.map((m) => m.id);
  const { results: rows } = await env.DB.prepare(
    `SELECT material_id, tuples FROM series WHERE material_id IN (${ids.map(() => "?").join(", ")})`,
  )
    .bind(...ids)
    .all<{ material_id: string; tuples: string }>();
  const stored = new Map(rows.map((r) => [r.material_id, JSON.parse(r.tuples) as PriceTuple[]]));

  const prior: PriceFile = { version: 1, generated_at: "", series: {}, refresh: {}, summary: null };
  for (const [id, s] of stored) prior.series[id] = s;
  const today = utcDate(now());
  const materials = batch.map((m) => {
    const range = rangeFor(prior.series[m.id], today);
    return range ? { ...m, source_config: { ...m.source_config, range } } : m;
  });
  const file = await refreshPrices(materials, [prior], budgeted(net, MAX_FETCHES_PER_RUN), now);

  const s = file.summary!;
  const errors = s.outcomes.filter((o) => !o.ok).map((o) => ({ id: o.material_id, error: o.error }));
  const cutoff = new Date(now().getTime() - RUN_LOG_DAYS * 86_400_000).toISOString();
  await env.DB.batch([
    ...ids.map((id) => {
      const r = file.refresh[id];
      return env.DB.prepare(
        "INSERT INTO series (material_id, tuples, refreshed_at, ok, price_usd, error) VALUES (?, ?, ?, ?, ?, ?) " +
          "ON CONFLICT (material_id) DO UPDATE SET tuples = excluded.tuples, refreshed_at = excluded.refreshed_at, " +
          "ok = excluded.ok, price_usd = excluded.price_usd, error = excluded.error",
      ).bind(id, JSON.stringify(file.series[id] ?? []), r.refreshed_at, r.ok ? 1 : 0, r.price_usd, r.error);
    }),
    env.DB.prepare(
      "INSERT OR REPLACE INTO runs (started_at, finished_at, ok, failed, errors) VALUES (?, ?, ?, ?, ?)",
    ).bind(s.started_at, s.finished_at, s.ok, s.failed, JSON.stringify(errors)),
    env.DB.prepare("DELETE FROM runs WHERE started_at < ?").bind(cutoff),
  ]);
  return file;
}

/** The PriceFile JSON, built by joining the stored history text rather than parsing it. */
export function priceFileJson(rows: SeriesRow[], generatedAt: string): string {
  const series = rows.map((r) => `${JSON.stringify(r.material_id)}:${r.tuples}`).join(",");
  const refresh = JSON.stringify(
    Object.fromEntries(
      rows.map((r) => [
        r.material_id,
        { refreshed_at: r.refreshed_at, ok: r.ok === 1, price_usd: r.price_usd, error: r.error },
      ]),
    ),
  );
  return `{"version":1,"generated_at":${JSON.stringify(generatedAt)},"series":{${series}},"refresh":${refresh},"summary":null}`;
}

const workerNet: NetDeps = {
  fetch: (url, init) => fetch(url, init),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

function authorized(request: Request, env: Env): boolean {
  return !!env.REFRESH_TOKEN && request.headers.get("Authorization") === `Bearer ${env.REFRESH_TOKEN}`;
}

export async function handleRequest(
  request: Request,
  env: Env,
  net: NetDeps = workerNet,
  now: () => Date = () => new Date(),
): Promise<Response> {
  const { pathname } = new URL(request.url);

  if (pathname === "/prices" && (request.method === "GET" || request.method === "HEAD")) {
    const latest = await env.DB.prepare("SELECT MAX(refreshed_at) AS at FROM series").first<{ at: string | null }>();
    if (!latest?.at) return json({ error: "No prices have been fetched yet." }, 503);
    const etag = `"${latest.at}"`;
    const headers = {
      ...CORS,
      ETag: etag,
      // Browsers revalidate on every poll (fetch cache: "no-cache") and get a 304 when unchanged.
      "Cache-Control": "public, max-age=60",
    };
    if (request.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers });
    const { results } = await env.DB.prepare(
      "SELECT material_id, tuples, refreshed_at, ok, price_usd, error FROM series ORDER BY material_id",
    ).all<SeriesRow>();
    return new Response(request.method === "HEAD" ? null : priceFileJson(results, latest.at), {
      headers: { "Content-Type": "application/json", ...headers },
    });
  }

  if (pathname === "/refresh" && request.method === "POST") {
    if (!authorized(request, env)) return json({ error: "Missing or wrong bearer token." }, 401);
    // ?batch=N refreshes N materials instead of the usual batch (for measuring run cost).
    const n = Number(new URL(request.url).searchParams.get("batch"));
    const batchSize = Number.isInteger(n) && n >= 1 && n <= 19 ? n : BATCH_SIZE;
    const file = await runRefresh(env, net, now, batchSize);
    return json(file.summary);
  }

  // Exactly one request to Yahoo, to see whether it answers Cloudflare at all.
  if (pathname === "/probe" && request.method === "GET") {
    if (!authorized(request, env)) return json({ error: "Missing or wrong bearer token." }, 401);
    const copper = marketMaterials().find((m) => m.id === "copper")!;
    const url = yahooUrl(
      { ...copper, source_config: { ...copper.source_config, range: "5d" } },
      "https://query1.finance.yahoo.com",
    );
    const res = await net.fetch(url, { headers: YAHOO_HEADERS });
    let closes: number | null = null;
    if (res.ok) {
      try {
        closes = parseYahooChart(await res.json(), "HG=F").history.length;
      } catch {
        closes = null;
      }
    }
    return json({ url, status: res.status, closes });
  }

  return json({ error: "Not found. Prices are at GET /prices." }, 404);
}

export default {
  fetch: (request: Request, env: Env) => handleRequest(request, env),
  scheduled: (_controller: unknown, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(runRefresh(env, workerNet, () => new Date()));
  },
};
