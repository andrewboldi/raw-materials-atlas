import { describe, expect, it } from "vitest";
import schema from "../../worker/schema.sql?raw";
import {
  BATCH_SIZE,
  handleRequest,
  marketMaterials,
  pickBatch,
  priceFileJson,
  rangeFor,
  runRefresh,
  type Env,
} from "../../worker/src/index";
import type { D1Database, D1PreparedStatement } from "../../worker/src/d1";
import type { NetDeps, PriceFile, PriceTuple } from "../../src/web/prices";

// node:sqlite, loaded at run time because Vite rewrites a static import of it.
const { DatabaseSync } = (globalThis as any).process.getBuiltinModule("node:sqlite");

/** D1 over an in-memory SQLite database with the Worker's real schema. */
function sqliteD1() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(schema);
  const statement = (q: string, values: unknown[] = []): D1PreparedStatement => ({
    bind: (...v) => statement(q, v),
    first: async <T,>() => (sql.prepare(q).get(...values) ?? null) as T | null,
    all: async <T,>() => ({ results: sql.prepare(q).all(...values) as T[] }),
    run: async () => sql.prepare(q).run(...values),
  });
  const db: D1Database = {
    prepare: (q) => statement(q),
    batch: async (stmts) => {
      sql.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        sql.exec("COMMIT");
        return out;
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
    },
  };
  const rows = <T,>(q: string, ...v: unknown[]) => sql.prepare(q).all(...v) as T[];
  return { db, rows };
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

const CENTS = ["ZW=F", "ZC=F", "ZS=F", "CT=F", "SB=F", "KC=F"];

/** Answers every ticker with `status` (a 2-close chart, Dec 3-4, when 200); records URLs. */
function net(status: number) {
  const calls: string[] = [];
  const deps: NetDeps = {
    sleep: async () => {},
    fetch: async (url) => {
      calls.push(url);
      const ticker = decodeURIComponent(url.split("/chart/")[1].split("?")[0]);
      return {
        ok: status === 200,
        status,
        json: async () => chart([100, 101], CENTS.includes(ticker) ? "USX" : "USD"),
      };
    },
  };
  return { deps, calls };
}

/** A clock that advances a minute per call, so each run has its own refresh times. */
function clock(start = "2026-12-05T15:00:00Z") {
  let t = Date.parse(start);
  return () => new Date((t += 60_000));
}

/** Runs needed to give every one of the 19 market materials a row. */
const RUNS_TO_COVER = Math.ceil(19 / BATCH_SIZE);

const env = (db: D1Database, token = "secret"): Env => ({ DB: db, REFRESH_TOKEN: token });
const get = (path: string, headers: Record<string, string> = {}) => new Request(`https://w.example${path}`, { headers });
const tickerOf = (url: string) => decodeURIComponent(url.split("/chart/")[1].split("?")[0]);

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

describe("marketMaterials and pickBatch", () => {
  const all = marketMaterials();

  it("lists only active Yahoo materials", () => {
    expect(all.length).toBe(19);
    expect(all.every((m) => m.source_type === "yahoo")).toBe(true);
    expect(all.map((m) => m.id)).toContain("copper");
    expect(all.map((m) => m.id)).not.toContain("lumber");
  });

  it("picks never-refreshed materials first, then the oldest, catalog order on ties", () => {
    const times = new Map(all.slice(0, 17).map((m, i) => [m.id, `2026-12-05T15:${String(i).padStart(2, "0")}:00Z`]));
    const picked = pickBatch(all, times, 4).map((m) => m.id);
    expect(picked).toEqual([all[17].id, all[18].id, all[0].id, all[1].id]);
    expect(pickBatch(all, new Map(), 3).map((m) => m.id)).toEqual(all.slice(0, 3).map((m) => m.id));
  });
});

describe("runRefresh", () => {
  it("refreshes one batch per run until every material has a row", async () => {
    const { db, rows } = sqliteD1();
    const now = clock();
    const first = net(200);
    await runRefresh(env(db), first.deps, now);
    expect(first.calls).toHaveLength(BATCH_SIZE);
    expect(rows("SELECT * FROM series")).toHaveLength(BATCH_SIZE);

    for (let i = 1; i < RUNS_TO_COVER; i++) await runRefresh(env(db), net(200).deps, now);
    expect(rows("SELECT * FROM series")).toHaveLength(19);

    // After that, each run takes the ones refreshed longest ago.
    const stalest = rows<{ material_id: string }>(`SELECT material_id FROM series ORDER BY refreshed_at LIMIT ${BATCH_SIZE}`);
    const fourth = net(200);
    await runRefresh(env(db), fourth.deps, now);
    const ticker = new Map(marketMaterials().map((m) => [m.id, String(m.source_config.ticker)]));
    expect(fourth.calls.map(tickerOf)).toEqual(stalest.map((r) => ticker.get(r.material_id)));
  });

  it("fetches a year for a new material, then only the days since its last stored close", async () => {
    const { db, rows } = sqliteD1();
    const stored = JSON.stringify(days(300, "2026-12-02"));
    await db
      .prepare("INSERT INTO series VALUES ('copper', ?, '2026-12-02T00:00:00Z', 1, 1, NULL)")
      .bind(stored)
      .run();
    const now = clock();
    const calls: string[] = [];
    for (let i = 0; i < RUNS_TO_COVER; i++) {
      const n = net(200);
      await runRefresh(env(db), n.deps, now);
      calls.push(...n.calls);
    }
    expect(calls.find((u) => u.includes("HG=F"))).toContain("range=5d");
    expect(calls.find((u) => u.includes("GC=F"))).toContain("range=1y");

    const series = (id: string) =>
      JSON.parse(rows<{ tuples: string }>("SELECT tuples FROM series WHERE material_id = ?", id)[0].tuples) as PriceTuple[];
    const copper = series("copper");
    expect(copper).toHaveLength(302); // stored history kept, Dec 3 and 4 added
    expect(copper.at(-1)![0]).toBe("2026-12-04");
    // Wheat is quoted in cents: stored in dollars.
    expect(series("wheat").at(-1)![1]).toBeCloseTo(1.01);
  });

  it("keeps stored history when Yahoo refuses, and still moves on to the next batch", async () => {
    const { db, rows } = sqliteD1();
    const now = clock();
    for (let i = 0; i < RUNS_TO_COVER; i++) await runRefresh(env(db), net(200).deps, now);
    // The next run's batch: the ones refreshed longest ago.
    const before = rows<{ material_id: string; tuples: string }>(
      `SELECT material_id, tuples FROM (SELECT * FROM series ORDER BY refreshed_at LIMIT ${BATCH_SIZE}) ORDER BY material_id`,
    );
    const refused = net(429);
    const file = await runRefresh(env(db), refused.deps, now);
    expect(file.summary!.ok).toBe(0);
    expect(refused.calls).toHaveLength(3); // the breaker stops after the first material's retries
    const after = rows<{ material_id: string; tuples: string; ok: number; error: string }>(
      `SELECT material_id, tuples, ok, error FROM series WHERE material_id IN (${before.map(() => "?").join(",")}) ORDER BY material_id`,
      ...before.map((b) => b.material_id),
    );
    expect(after.map((a) => a.tuples)).toEqual(before.map((b) => b.tuples));
    expect(after.every((a) => a.ok === 0)).toBe(true);
    expect(after[0].error).toMatch(/429/);

    // Those failures count as refreshed, so the next run takes a different batch.
    const next = net(200);
    await runRefresh(env(db), next.deps, now);
    expect(next.calls.map(tickerOf)).not.toContain(tickerOf(refused.calls[0]));
  });

  it("stays under the free plan's 50 requests per run when Yahoo keeps failing with 5xx", async () => {
    const { db } = sqliteD1();
    const { deps, calls } = net(503);
    const file = await runRefresh(env(db), deps, clock(), 19);
    expect(calls.length).toBeLessThanOrEqual(40);
    expect(file.summary!.ok).toBe(0);
    expect(file.summary!.outcomes.at(-1)!.error).toMatch(/request budget/);
  });

  it("logs each run and drops log rows older than 30 days", async () => {
    const { db, rows } = sqliteD1();
    await db.prepare("INSERT INTO runs VALUES (?, ?, 1, 0, '[]')").bind("2026-10-01T00:00:00.000Z", "2026-10-01T00:00:01.000Z").run();
    await runRefresh(env(db), net(200).deps, clock());
    const log = rows<{ started_at: string; ok: number; failed: number }>("SELECT started_at, ok, failed FROM runs");
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ ok: BATCH_SIZE, failed: 0 });
  });
});

describe("GET /prices", () => {
  it("answers 503 before the first run", async () => {
    const res = await handleRequest(get("/prices"), env(sqliteD1().db));
    expect(res.status).toBe(503);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("serves every stored material as one price file, with CORS, an ETag, and 304 when unchanged", async () => {
    const { db } = sqliteD1();
    const now = clock();
    for (let i = 0; i < RUNS_TO_COVER; i++) await runRefresh(env(db), net(200).deps, now);

    const res = await handleRequest(get("/prices"), env(db));
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const file = (await res.json()) as PriceFile;
    expect(Object.keys(file.series)).toHaveLength(19);
    expect(Object.keys(file.refresh)).toHaveLength(19);
    expect(file.refresh.copper).toMatchObject({ ok: true, error: null });
    expect(file.generated_at).toBe(
      Object.values(file.refresh)
        .map((r) => r.refreshed_at)
        .sort()
        .at(-1),
    );

    const etag = res.headers.get("ETag")!;
    expect(etag).toBe(`"${file.generated_at}"`);
    const again = await handleRequest(get("/prices", { "If-None-Match": etag }), env(db));
    expect(again.status).toBe(304);
    expect(again.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await again.text()).toBe("");

    // A new run changes the ETag.
    await runRefresh(env(db), net(200).deps, now);
    const changed = await handleRequest(get("/prices", { "If-None-Match": etag }), env(db));
    expect(changed.status).toBe(200);
  });

  it("joins stored text into valid JSON identical to building the object", () => {
    const rows = [
      { material_id: "a", tuples: '[["2026-12-04",1.5,"yahoo:A"]]', refreshed_at: "t1", ok: 1, price_usd: 1.5, error: null },
      { material_id: 'b"q', tuples: "[]", refreshed_at: "t2", ok: 0, price_usd: null, error: 'http 429 "x"' },
    ];
    expect(JSON.parse(priceFileJson(rows, "t2"))).toEqual({
      version: 1,
      generated_at: "t2",
      series: { a: [["2026-12-04", 1.5, "yahoo:A"]], 'b"q': [] },
      refresh: {
        a: { refreshed_at: "t1", ok: true, price_usd: 1.5, error: null },
        'b"q': { refreshed_at: "t2", ok: false, price_usd: null, error: 'http 429 "x"' },
      },
      summary: null,
    });
  });
});

describe("token-protected routes", () => {
  it("refuses /refresh and /probe without the right token, and when no token is configured", async () => {
    const { db } = sqliteD1();
    const { deps, calls } = net(200);
    const post = (h: Record<string, string>) => new Request("https://w.example/refresh", { method: "POST", headers: h });
    const now = clock();
    expect((await handleRequest(post({}), env(db), deps, now)).status).toBe(401);
    expect((await handleRequest(post({ Authorization: "Bearer nope" }), env(db), deps, now)).status).toBe(401);
    expect((await handleRequest(post({ Authorization: "Bearer " }), env(db, ""), deps, now)).status).toBe(401);
    expect((await handleRequest(get("/probe"), env(db), deps, now)).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("/refresh runs one batch and returns its summary", async () => {
    const { db, rows } = sqliteD1();
    const req = new Request("https://w.example/refresh", { method: "POST", headers: { Authorization: "Bearer secret" } });
    const res = await handleRequest(req, env(db), net(200).deps, clock());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ total: BATCH_SIZE, failed: 0 });
    expect(rows("SELECT * FROM series")).toHaveLength(BATCH_SIZE);
  });

  it("/probe sends exactly one request to Yahoo and reports what came back", async () => {
    const refused = net(429);
    const res = await handleRequest(get("/probe", { Authorization: "Bearer secret" }), env(sqliteD1().db), refused.deps);
    expect(refused.calls).toHaveLength(1);
    expect(await res.json()).toMatchObject({ status: 429, closes: null });

    const ok = net(200);
    const res2 = await handleRequest(get("/probe", { Authorization: "Bearer secret" }), env(sqliteD1().db), ok.deps);
    expect(ok.calls).toHaveLength(1);
    expect(await res2.json()).toMatchObject({ status: 200, closes: 2 });
  });
});

it("unknown paths are 404", async () => {
  expect((await handleRequest(get("/"), env(sqliteD1().db))).status).toBe(404);
});
