// Price data for the web build: the file format the site loads, and the
// fetchers that produce it (ports of src-tauri/src/fetcher/*).
//
// Shared by the browser backend and scripts/fetch_prices.ts, which Node runs
// with type stripping: keep this file free of runtime imports.

import type { Material, RefreshOutcome, RefreshSummary } from "../types";

/** One daily observation: date (YYYY-MM-DD), price in USD per material unit, source label. */
export type PriceTuple = [date: string, price: number, source: string];

export interface RefreshEntry {
  refreshed_at: string;
  ok: boolean;
  price_usd: number | null;
  error: string | null;
}

/** The file served at data/prices.json. */
export interface PriceFile {
  version: 1;
  generated_at: string;
  series: Record<string, PriceTuple[]>;
  refresh: Record<string, RefreshEntry>;
  summary: RefreshSummary | null;
}

export function emptyPriceFile(): PriceFile {
  return { version: 1, generated_at: "", series: {}, refresh: {}, summary: null };
}

/** Upsert `next` over `base` by date (like the desktop `prices` table), ascending by date. */
export function mergeSeries(base: PriceTuple[] = [], next: PriceTuple[] = []): PriceTuple[] {
  const byDate = new Map<string, PriceTuple>();
  for (const p of base) byDate.set(p[0], p);
  for (const p of next) byDate.set(p[0], p);
  return [...byDate.values()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

export function utcDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export interface FetchedSeries {
  currentPrice: number;
  currency: string;
  /** Ascending, one entry per date, native units. */
  history: [string, number][];
  sourceLabel: string;
}

/** `FetchedSeries::ensure_usd`, extended to accept USX (US cents), which Yahoo
 *  uses for grain and softs futures (ZW, ZC, ZS, CT, SB, KC). */
export function toUsd(s: FetchedSeries): FetchedSeries {
  const cur = s.currency.toUpperCase();
  if (cur === "USD") return s;
  if (cur === "USX") {
    return {
      ...s,
      currency: "USD",
      currentPrice: s.currentPrice / 100,
      history: s.history.map(([d, p]) => [d, p / 100]),
    };
  }
  throw new Error(`source unavailable for ${s.sourceLabel}: unsupported currency: ${s.currency}`);
}

/** Price tuples as the desktop app stores them: native price × unit_multiplier. */
export function seriesToTuples(s: FetchedSeries, unitMultiplier: number): PriceTuple[] {
  const m = unitMultiplier !== 0 ? unitMultiplier : 1;
  return s.history.map(([d, p]) => [d, p * m, s.sourceLabel]);
}

// ── Static source (static_source.rs) ────────────────────────────────────

export function staticSeries(material: Material, today: string): FetchedSeries {
  const price = material.source_config["static_price"];
  if (typeof price !== "number") {
    throw new Error(
      `config error: material ${material.id} is static-sourced but missing source_config.static_price`,
    );
  }
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error(`config error: material ${material.id} has invalid static_price: ${price}`);
  }
  const currency = material.source_config["currency"];
  return {
    currentPrice: price,
    currency: typeof currency === "string" ? currency : "USD",
    history: [[today, price]],
    sourceLabel: `static:${material.id}`,
  };
}

// ── Yahoo Finance chart endpoint (yahoo.rs) ─────────────────────────────

const QUERY_HOSTS = ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"];
const RANGES = ["1d", "5d", "1mo", "3mo", "6mo", "1y", "2y", "5y", "10y", "max"];
const INTERVALS = ["1d", "1wk", "1mo"];

/** Same headers the desktop app sends (fetcher/mod.rs, yahoo.rs). */
export const YAHOO_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) " +
    "Chrome/126.0.0.0 Safari/537.36 RawMaterialsAtlas/0.1",
  Accept: "application/json",
  "Accept-Language": "en-US,en;q=0.9",
};

function encodePath(s: string): string {
  let out = "";
  for (const b of new TextEncoder().encode(s)) {
    const c = String.fromCharCode(b);
    out += /[A-Za-z0-9\-_.~=]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

export function yahooUrl(material: Material, host: string): string {
  const cfg = material.source_config;
  const ticker = cfg["ticker"];
  if (typeof ticker !== "string") {
    throw new Error(
      `config error: material ${material.id} is yahoo-sourced but missing source_config.ticker`,
    );
  }
  const range = typeof cfg["range"] === "string" ? cfg["range"] : "1y";
  const interval = typeof cfg["interval"] === "string" ? cfg["interval"] : "1d";
  if (!RANGES.includes(range)) {
    throw new Error(`config error: invalid yahoo range '${range}' for ${material.id}`);
  }
  if (!INTERVALS.includes(interval)) {
    throw new Error(`config error: invalid yahoo interval '${interval}' for ${material.id}`);
  }
  const q = new URLSearchParams({ range, interval, includePrePost: "false", events: "div,splits" });
  return `${host}/v8/finance/chart/${encodePath(ticker)}?${q}`;
}

interface ChartJson {
  chart?: {
    result?: {
      meta?: { currency?: string | null; regularMarketPrice?: number | null };
      timestamp?: number[] | null;
      indicators?: { quote?: { close?: (number | null)[] }[] };
    }[] | null;
    error?: { code: string; description: string } | null;
  };
}

/** `parse_envelope`: daily closes (dropping null and non-positive), deduped by date. */
export function parseYahooChart(body: unknown, ticker: string): FetchedSeries {
  const chart = (body as ChartJson | null)?.chart;
  if (chart?.error) {
    throw new Error(
      `source unavailable for ${ticker}: yahoo error ${chart.error.code}: ${chart.error.description}`,
    );
  }
  const result = chart?.result?.[0];
  if (!result) throw new Error(`parse error: yahoo ${ticker} returned no chart.result`);
  const timestamps = result.timestamp;
  if (!timestamps) throw new Error(`parse error: yahoo ${ticker} missing timestamps`);
  const close = result.indicators?.quote?.[0]?.close;
  if (!close) throw new Error(`parse error: yahoo ${ticker} missing indicators.quote`);
  if (timestamps.length !== close.length) {
    throw new Error(
      `parse error: yahoo ${ticker}: timestamp/close length mismatch (${timestamps.length} vs ${close.length})`,
    );
  }
  const byDate = new Map<string, number>();
  timestamps.forEach((ts, i) => {
    const price = close[i];
    if (price == null || !Number.isFinite(price) || price <= 0) return;
    const date = utcDate(new Date(ts * 1000));
    if (!byDate.has(date)) byDate.set(date, price); // dedup keeps the first, like Vec::dedup_by_key
  });
  if (byDate.size === 0) throw new Error(`parse error: yahoo ${ticker}: no usable closes in series`);
  const history = [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const lastClose = history[history.length - 1][1];
  const rmp = result.meta?.regularMarketPrice;
  return {
    currentPrice: rmp != null && Number.isFinite(rmp) && rmp > 0 ? rmp : lastClose,
    currency: result.meta?.currency ?? "USD",
    history,
    sourceLabel: `yahoo:${ticker}`,
  };
}

export interface NetDeps {
  fetch: (url: string, init: { headers: Record<string, string> }) => Promise<{
    ok: boolean;
    status: number;
    json: () => Promise<unknown>;
  }>;
  sleep: (ms: number) => Promise<void>;
}

/** `fetch_chart`: 3 attempts alternating hosts, backing off on 429, 5xx and network errors. */
export async function fetchYahoo(material: Material, net: NetDeps): Promise<FetchedSeries> {
  const ticker = String(material.source_config["ticker"] ?? material.id);
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 3; ) {
    const url = yahooUrl(material, QUERY_HOSTS[attempt % QUERY_HOSTS.length]);
    try {
      const res = await net.fetch(url, { headers: YAHOO_HEADERS });
      if (res.ok) return parseYahooChart(await res.json(), ticker);
      if (res.status !== 429 && res.status < 500) {
        throw Object.assign(new Error(`http ${res.status} from ${url}`), { final: true });
      }
      lastErr = new Error(`http ${res.status} from ${url}`);
    } catch (e) {
      if ((e as { final?: boolean }).final || !(e instanceof TypeError)) throw e;
      lastErr = new Error(`network error: ${e.message}`);
    }
    attempt += 1;
    await net.sleep(600 * 2 ** Math.min(attempt, 4));
  }
  throw lastErr ?? new Error(`source unavailable for ${ticker}: exhausted retries`);
}

// ── Full refresh (commands.rs do_refresh), with history carried over ────

/**
 * Refresh every active material and merge the results over `priors` (oldest
 * first). A material that fails keeps its previous series and is marked failed,
 * so a bad upstream day never blanks the site. Once Yahoo rate-limits a ticker
 * through all its retries, the remaining Yahoo tickers are skipped for this run.
 */
export async function refreshPrices(
  materials: Material[],
  priors: PriceFile[],
  net: NetDeps,
  now: () => Date,
): Promise<PriceFile> {
  const series: Record<string, PriceTuple[]> = {};
  const refresh: Record<string, RefreshEntry> = {};
  for (const prior of priors) {
    for (const [id, tuples] of Object.entries(prior.series)) {
      series[id] = mergeSeries(series[id], tuples);
    }
    Object.assign(refresh, prior.refresh);
  }

  const started = now();
  const outcomes: RefreshOutcome[] = [];
  let yahooRateLimited = false;
  const active = materials.filter((m) => m.is_active);
  for (const [i, m] of active.entries()) {
    let outcome: RefreshOutcome;
    try {
      let fetched: FetchedSeries;
      if (m.source_type === "yahoo") {
        if (yahooRateLimited) throw new Error("skipped: Yahoo is rate-limiting this run (HTTP 429)");
        try {
          fetched = await fetchYahoo(m, net);
        } catch (e) {
          if (e instanceof Error && e.message.startsWith("http 429")) yahooRateLimited = true;
          throw e;
        }
      } else if (m.source_type === "static") fetched = staticSeries(m, utcDate(now()));
      else if (m.source_type === "manual") {
        throw new Error(
          `source unavailable for ${m.id}: manual source — enter price via the catalog page`,
        );
      } else {
        throw new Error(
          `source unavailable for ${m.id}: source type '${m.source_type}' requires API keys not configured in this build`,
        );
      }
      const usd = toUsd(fetched);
      const tuples = seriesToTuples(usd, m.unit_multiplier);
      const before = series[m.id]?.length ?? 0;
      series[m.id] = mergeSeries(series[m.id], tuples);
      const mult = m.unit_multiplier !== 0 ? m.unit_multiplier : 1;
      outcome = {
        material_id: m.id,
        ok: true,
        price: usd.currentPrice * mult,
        error: null,
        history_inserted: series[m.id].length - before,
      };
    } catch (e) {
      outcome = {
        material_id: m.id,
        ok: false,
        price: null,
        error: e instanceof Error ? e.message : String(e),
        history_inserted: 0,
      };
    }
    outcomes.push(outcome);
    refresh[m.id] = {
      refreshed_at: now().toISOString(),
      ok: outcome.ok,
      price_usd: outcome.price,
      error: outcome.error,
    };
    if (m.source_type === "yahoo" && !yahooRateLimited && i < active.length - 1) await net.sleep(300);
  }

  const finished = now();
  const ok = outcomes.filter((o) => o.ok).length;
  return {
    version: 1,
    generated_at: finished.toISOString(),
    series,
    refresh,
    summary: {
      started_at: started.toISOString(),
      finished_at: finished.toISOString(),
      total: outcomes.length,
      ok,
      failed: outcomes.length - ok,
      outcomes,
    },
  };
}
