import { describe, expect, it } from "vitest";
import { handleRequest, marketMaterials, rangeFor, runRefresh, type Env } from "../../worker/src/index";
import type { D1Database, D1PreparedStatement } from "../../worker/src/d1";
import type { NetDeps, PriceFile, PriceTuple } from "../../src/web/prices";

/** In-memory stand-in for the D1 tables the Worker uses. */
function fakeD1() {
  const tables = {
    snapshot: null as { body: string; generated_at: string } | null,
    runs: new Map<string, { ok: number; failed: number; errors: string }>(),
  };
  const statement = (query: string, args: unknown[] = []): D1PreparedStatement => ({
    bind: (...values) => statement(query, values),
    first: async <T,>() => (query.startsWith("SELECT body") ? (tables.snapshot as T | null) : null),
    run: async () => {
      if (query.startsWith("INSERT INTO snapshot")) {
        tables.snapshot = { body: String(args[0]), generated_at: String(args[1]) };
      } else if (query.startsWith("INSERT OR REPLACE INTO runs")) {
        tables.runs.set(String(args[0]), { ok: Number(args[2]), failed: Number(args[3]), errors: String(args[4]) });
      } else if (query.startsWith("DELETE FROM runs")) {
        for (const k of [...tables.runs.keys()]) if (k < String(args[0])) tables.runs.delete(k);
      } else {
        throw new Error(`fakeD1: unexpected query ${query}`);
      }
      return {};
    },
  });
  const db: D1Database = {
    prepare: (q) => statement(q),
    batch: async (stmts) => Promise.all(stmts.map((s) => s.run())),
  };
  return { db, tables };
}

const T0 = Date.UTC(2026, 11, 3) / 1000;
function chart(closes: number[], currency = "USD") {
  return {
    chart: {
      result: [
        {
          meta: { currency, regularMarketPrice: null },
          timestamp: closes.map((_, i) => T0 + i * 86400 + 14 * 3600),
          indicators: { quote: [{ close: closes }] },
        },
      ],
      error: null,
    },
  };
}

/** Answers every ticker with `status` (and a 2-close chart when 200); records URLs. */
function net(status: number, perTicker: Record<string, number> = {}) {
  const calls: string[] = [];
  const deps: NetDeps = {
    sleep: async () => {},
    fetch: async (url) => {
      calls.push(url);
      const ticker = decodeURIComponent(url.split("/chart/")[1].split("?")[0]);
      const s = perTicker[ticker] ?? status;
      const cents = ["ZW=F", "ZC=F", "ZS=F", "CT=F", "SB=F", "KC=F"].includes(ticker);
      return { ok: s === 200, status: s, json: async () => chart([100, 101], cents ? "USX" : "USD") };
    },
  };
  return { deps, calls };
}

const NOW = () => new Date("2026-12-05T15:00:00Z");
const env = (db: D1Database, token = "secret"): Env => ({ DB: db, REFRESH_TOKEN: token });
const get = (path: string, headers: Record<string, string> = {}) =>
  new Request(`https://w.example${path}`, { headers });

function days(n: number, last: string): PriceTuple[] {
  const end = Date.parse(last);
  return Array.from({ length: n }, (_, i) => [
    new Date(end - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10),
    1,
    "t",
  ]);
}

describe("rangeFor", () => {
  it("fetches the configured full range for a short or missing series", () => {
    expect(rangeFor(undefined, "2026-12-05")).toBeUndefined();
    expect(rangeFor(days(50, "2026-12-04"), "2026-12-05")).toBeUndefined();
  });
  it("fetches only back to the last stored close", () => {
    expect(rangeFor(days(300, "2026-12-04"), "2026-12-05")).toBe("5d");
    expect(rangeFor(days(300, "2026-12-01"), "2026-12-05")).toBe("5d");
    expect(rangeFor(days(300, "2026-11-20"), "2026-12-05")).toBe("1mo");
    expect(rangeFor(days(300, "2026-10-01"), "2026-12-05")).toBe("3mo");
    expect(rangeFor(days(300, "2026-07-01"), "2026-12-05")).toBe("6mo");
    expect(rangeFor(days(300, "2025-12-01"), "2026-12-05")).toBeUndefined();
  });
});

describe("marketMaterials", () => {
  it("lists only active Yahoo materials", () => {
    const ms = marketMaterials({ version: 1, generated_at: "", series: {}, refresh: {}, summary: null }, "2026-12-05");
    expect(ms.length).toBeGreaterThan(10);
    expect(ms.every((m) => m.source_type === "yahoo")).toBe(true);
    expect(ms.map((m) => m.id)).toContain("copper");
    expect(ms.map((m) => m.id)).not.toContain("lumber");
  });
});

describe("runRefresh", () => {
  it("starts from the baseline, fetches short ranges for long series, and stores the file", async () => {
    const { db, tables } = fakeD1();
    const { deps, calls } = net(200);
    const file = await runRefresh(env(db), deps, NOW);

    expect(file.summary!.failed).toBe(0);
    // Baseline copper history is kept and the new closes are merged in.
    expect(file.series.copper.length).toBeGreaterThan(300);
    expect(file.series.copper.at(-1)![0]).toBe("2026-12-04");
    expect(calls.find((u) => u.includes("HG=F"))).toContain("range=5d");
    // Cents-quoted wheat has no baseline: it gets a full year and is converted to dollars.
    expect(calls.find((u) => u.includes("ZW=F"))).toContain("range=1y");
    expect(file.series.wheat.at(-1)![1]).toBeCloseTo(1.01);
    // Static materials are priced in the browser, not here.
    expect(file.series.lumber).toBeUndefined();

    expect(JSON.parse(tables.snapshot!.body).generated_at).toBe(file.generated_at);
    expect([...tables.runs.values()][0]).toMatchObject({ ok: file.summary!.ok, failed: 0 });
  });

  it("keeps stored history when Yahoo refuses, and marks the materials failed", async () => {
    const { db, tables } = fakeD1();
    await runRefresh(env(db), net(200).deps, NOW);
    const before = JSON.parse(tables.snapshot!.body) as PriceFile;

    const { deps, calls } = net(429);
    const file = await runRefresh(env(db), deps, () => new Date("2026-12-05T15:15:00Z"));
    expect(file.series.copper).toEqual(before.series.copper);
    expect(file.refresh.copper.ok).toBe(false);
    expect(file.summary!.ok).toBe(0);
    // The breaker stops after the first rate-limited material's retries.
    expect(calls.length).toBe(3);
    expect(tables.runs.size).toBe(2);
  });

  it("stays under the free plan's 50 requests per run when Yahoo keeps failing with 5xx", async () => {
    const { db } = fakeD1();
    const { deps, calls } = net(503);
    const file = await runRefresh(env(db), deps, NOW);
    expect(calls.length).toBeLessThanOrEqual(40);
    expect(file.summary!.ok).toBe(0);
    expect(file.summary!.outcomes.at(-1)!.error).toMatch(/request budget/);
  });

  it("drops run-log rows older than 30 days", async () => {
    const { db, tables } = fakeD1();
    tables.runs.set("2026-10-01T00:00:00.000Z", { ok: 1, failed: 0, errors: "[]" });
    await runRefresh(env(db), net(200).deps, NOW);
    expect([...tables.runs.keys()]).not.toContain("2026-10-01T00:00:00.000Z");
  });
});

describe("GET /prices", () => {
  it("answers 503 before the first run", async () => {
    const res = await handleRequest(get("/prices"), env(fakeD1().db));
    expect(res.status).toBe(503);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("serves the stored file with CORS and an ETag, and 304 when unchanged", async () => {
    const { db } = fakeD1();
    const file = await runRefresh(env(db), net(200).deps, NOW);
    const res = await handleRequest(get("/prices"), env(db));
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const etag = res.headers.get("ETag")!;
    expect(etag).toBe(`"${file.generated_at}"`);
    expect(((await res.json()) as PriceFile).generated_at).toBe(file.generated_at);

    const again = await handleRequest(get("/prices", { "If-None-Match": etag }), env(db));
    expect(again.status).toBe(304);
    expect(again.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await again.text()).toBe("");
  });
});

describe("token-protected routes", () => {
  it("refuses /refresh and /probe without the right token, and when no token is configured", async () => {
    const { db } = fakeD1();
    const { deps, calls } = net(200);
    const post = (h: Record<string, string>) => new Request("https://w.example/refresh", { method: "POST", headers: h });
    expect((await handleRequest(post({}), env(db), deps, NOW)).status).toBe(401);
    expect((await handleRequest(post({ Authorization: "Bearer nope" }), env(db), deps, NOW)).status).toBe(401);
    expect((await handleRequest(post({ Authorization: "Bearer " }), env(db, ""), deps, NOW)).status).toBe(401);
    expect((await handleRequest(get("/probe"), env(db), deps, NOW)).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("/refresh runs a refresh and returns its summary", async () => {
    const { db, tables } = fakeD1();
    const req = new Request("https://w.example/refresh", { method: "POST", headers: { Authorization: "Bearer secret" } });
    const res = await handleRequest(req, env(db), net(200).deps, NOW);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { failed: number }).failed).toBe(0);
    expect(tables.snapshot).not.toBeNull();
  });

  it("/probe sends exactly one request to Yahoo and reports what came back", async () => {
    const { deps, calls } = net(429);
    const res = await handleRequest(get("/probe", { Authorization: "Bearer secret" }), env(fakeD1().db), deps, NOW);
    expect(calls).toHaveLength(1);
    expect(await res.json()).toMatchObject({ status: 429, closes: null });

    const ok = net(200);
    const res2 = await handleRequest(get("/probe", { Authorization: "Bearer secret" }), env(fakeD1().db), ok.deps, NOW);
    expect(ok.calls).toHaveLength(1);
    expect(await res2.json()).toMatchObject({ status: 200, closes: 2 });
  });
});

it("unknown paths are 404", async () => {
  expect((await handleRequest(get("/"), env(fakeD1().db))).status).toBe(404);
});
