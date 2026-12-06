// Cloudflare Worker behind the website's live prices.
//
// On a cron (wrangler.toml) it fetches the latest daily closes from Yahoo
// Finance for the market-traded materials, merges them into the stored price
// file, and saves that file as one row in D1. GET /prices serves the file to
// the website with CORS and an ETag, so a poll that finds nothing new gets a
// body-less 304.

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
import baselineJson from "../../data/baseline-prices.json";
import type { D1Database, ExecutionContext } from "./d1";

export interface Env {
  DB: D1Database;
  /** Bearer token for POST /refresh and GET /probe (`wrangler secret put REFRESH_TOKEN`). */
  REFRESH_TOKEN?: string;
}

/** A series this long already holds most of a year; later runs fetch only what's missing. */
const FULL_HISTORY_POINTS = 200;
const RUN_LOG_DAYS = 30;
/** Workers Free allows 50 subrequests per invocation; a run stops fetching well before that. */
const MAX_FETCHES_PER_RUN = 40;

const CORS = { "Access-Control-Allow-Origin": "*" };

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

export function marketMaterials(prior: PriceFile, today: string): Material[] {
  return (seedJson as unknown as SeedFile).materials
    .map(materialFromSeed)
    .filter((m) => m.source_type === "yahoo" && m.is_active)
    .map((m) => {
      const range = rangeFor(prior.series[m.id], today);
      return range ? { ...m, source_config: { ...m.source_config, range } } : m;
    });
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

async function readSnapshot(db: D1Database) {
  return db
    .prepare("SELECT body, generated_at FROM snapshot WHERE id = 1")
    .first<{ body: string; generated_at: string }>();
}

/** One refresh: fetch, merge over the stored file (or the baseline on the first run), save. */
export async function runRefresh(env: Env, net: NetDeps, now: () => Date): Promise<PriceFile> {
  const stored = await readSnapshot(env.DB);
  const prior = stored ? (JSON.parse(stored.body) as PriceFile) : (baselineJson as unknown as PriceFile);
  const materials = marketMaterials(prior, utcDate(now()));
  const file = await refreshPrices(materials, [prior], budgeted(net, MAX_FETCHES_PER_RUN), now);
  const s = file.summary!;
  const errors = s.outcomes.filter((o) => !o.ok).map((o) => ({ id: o.material_id, error: o.error }));
  const cutoff = new Date(now().getTime() - RUN_LOG_DAYS * 86_400_000).toISOString();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO snapshot (id, body, generated_at) VALUES (1, ?1, ?2) " +
        "ON CONFLICT (id) DO UPDATE SET body = excluded.body, generated_at = excluded.generated_at",
    ).bind(JSON.stringify(file), file.generated_at),
    env.DB.prepare(
      "INSERT OR REPLACE INTO runs (started_at, finished_at, ok, failed, errors) VALUES (?1, ?2, ?3, ?4, ?5)",
    ).bind(s.started_at, s.finished_at, s.ok, s.failed, JSON.stringify(errors)),
    env.DB.prepare("DELETE FROM runs WHERE started_at < ?1").bind(cutoff),
  ]);
  return file;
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
    const stored = await readSnapshot(env.DB);
    if (!stored) return json({ error: "No prices have been fetched yet." }, 503);
    const etag = `"${stored.generated_at}"`;
    const headers = {
      ...CORS,
      ETag: etag,
      // Browsers revalidate on every poll (fetch cache: "no-cache") and get a 304 when unchanged.
      "Cache-Control": "public, max-age=60",
    };
    if (request.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers });
    return new Response(request.method === "HEAD" ? null : stored.body, {
      headers: { "Content-Type": "application/json", ...headers },
    });
  }

  if (pathname === "/refresh" && request.method === "POST") {
    if (!authorized(request, env)) return json({ error: "Missing or wrong bearer token." }, 401);
    const file = await runRefresh(env, net, now);
    return json(file.summary);
  }

  // Exactly one request to Yahoo, to see whether it answers Cloudflare at all.
  if (pathname === "/probe" && request.method === "GET") {
    if (!authorized(request, env)) return json({ error: "Missing or wrong bearer token." }, 401);
    const copper = marketMaterials({ version: 1, generated_at: "", series: {}, refresh: {}, summary: null }, "")
      .find((m) => m.id === "copper")!;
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
