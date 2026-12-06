import {
  fetchYahoo,
  mergeSeries,
  parseYahooChart,
  refreshPrices,
  seriesToTuples,
  toUsd,
  yahooUrl,
  type NetDeps,
  type PriceFile,
} from "../../src/web/prices";
import { materialFromSeed } from "../../src/web/seed";
import type { Material } from "../../src/types";

const DAY = 86400;
const T0 = Date.UTC(2026, 0, 5) / 1000; // 2026-01-05

function chart(closes: (number | null)[], opts: { currency?: string; rmp?: number | null; start?: number } = {}) {
  const start = opts.start ?? T0;
  return {
    chart: {
      result: [
        {
          meta: { currency: opts.currency ?? "USD", regularMarketPrice: opts.rmp ?? null },
          timestamp: closes.map((_, i) => start + i * DAY + 14 * 3600),
          indicators: { quote: [{ close: closes }] },
        },
      ],
      error: null,
    },
  };
}

function yahooMaterial(id: string, ticker: string, extra: Partial<Material> = {}): Material {
  return {
    ...materialFromSeed({
      id,
      name: id,
      category: "metals",
      unit: "lb",
      source_type: "yahoo",
      source_config: { ticker },
    }),
    ...extra,
  };
}

function fakeNet(responses: Record<string, { status: number; body?: unknown }[]>) {
  const calls: string[] = [];
  const net: NetDeps = {
    sleep: async () => {},
    fetch: async (url) => {
      calls.push(url);
      const ticker = decodeURIComponent(url.split("/chart/")[1].split("?")[0]);
      const queue = responses[ticker];
      const r = queue && queue.length > 1 ? queue.shift()! : queue?.[0] ?? { status: 404 };
      return { ok: r.status === 200, status: r.status, json: async () => r.body };
    },
  };
  return { net, calls };
}

describe("parseYahooChart", () => {
  it("drops null and non-positive closes and keys points by UTC date", () => {
    const s = parseYahooChart(chart([1, null, 0, -2, 5]), "X=F");
    expect(s.history).toEqual([
      ["2026-01-05", 1],
      ["2026-01-09", 5],
    ]);
    expect(s.sourceLabel).toBe("yahoo:X=F");
  });

  it("uses regularMarketPrice as current price, else the last close", () => {
    expect(parseYahooChart(chart([1, 2], { rmp: 3 }), "X").currentPrice).toBe(3);
    expect(parseYahooChart(chart([1, 2]), "X").currentPrice).toBe(2);
  });

  it("reports Yahoo errors and malformed payloads", () => {
    expect(() =>
      parseYahooChart({ chart: { result: null, error: { code: "Not Found", description: "No data" } } }, "BAD"),
    ).toThrow(/yahoo error Not Found/);
    expect(() => parseYahooChart({ chart: { result: [] } }, "X")).toThrow(/no chart.result/);
    const mismatch = chart([1, 2]);
    mismatch.chart.result[0].timestamp.pop();
    expect(() => parseYahooChart(mismatch, "X")).toThrow(/length mismatch/);
    expect(() => parseYahooChart(chart([null, 0]), "X")).toThrow(/no usable closes/);
  });
});

describe("toUsd", () => {
  it("converts US-cent quotes (USX) to dollars", () => {
    // Wheat, corn, soybeans, cotton, sugar and coffee futures are quoted in cents.
    const s = toUsd(parseYahooChart(chart([550, 560], { currency: "USX", rmp: 565 }), "ZW=F"));
    expect(s.currency).toBe("USD");
    expect(s.currentPrice).toBeCloseTo(5.65);
    expect(s.history.map(([, p]) => p)).toEqual([5.5, 5.6]);
  });

  it("rejects other currencies", () => {
    expect(() => toUsd(parseYahooChart(chart([1], { currency: "EUR" }), "X"))).toThrow(/unsupported currency: EUR/);
  });
});

describe("seriesToTuples and mergeSeries", () => {
  it("applies unit_multiplier (aluminum: $/tonne to $/lb)", () => {
    const s = parseYahooChart(chart([2600]), "ALI=F");
    const [[, price, source]] = seriesToTuples(s, 0.000453592);
    expect(price).toBeCloseTo(1.1793, 4);
    expect(source).toBe("yahoo:ALI=F");
  });

  it("treats a zero multiplier as 1", () => {
    expect(seriesToTuples(parseYahooChart(chart([7]), "X"), 0)[0][1]).toBe(7);
  });

  it("upserts by date and sorts ascending", () => {
    const merged = mergeSeries(
      [
        ["2026-01-02", 2, "a"],
        ["2026-01-01", 1, "a"],
      ],
      [
        ["2026-01-02", 20, "b"],
        ["2026-01-03", 3, "b"],
      ],
    );
    expect(merged).toEqual([
      ["2026-01-01", 1, "a"],
      ["2026-01-02", 20, "b"],
      ["2026-01-03", 3, "b"],
    ]);
  });
});

describe("yahooUrl", () => {
  it("builds the desktop app's request", () => {
    expect(yahooUrl(yahooMaterial("copper", "HG=F"), "https://query1.finance.yahoo.com")).toBe(
      "https://query1.finance.yahoo.com/v8/finance/chart/HG=F?range=1y&interval=1d&includePrePost=false&events=div%2Csplits",
    );
    expect(yahooUrl(yahooMaterial("idx", "^GSPC"), "h")).toContain("/chart/%5EGSPC?");
  });

  it("rejects invalid config", () => {
    expect(() => yahooUrl(yahooMaterial("x", "X", { source_config: {} }), "h")).toThrow(/missing source_config.ticker/);
    expect(() => yahooUrl(yahooMaterial("x", "X", { source_config: { ticker: "X", range: "3y" } }), "h")).toThrow(
      /invalid yahoo range/,
    );
  });
});

describe("fetchYahoo", () => {
  it("retries 429s on alternating hosts, then succeeds", async () => {
    const { net, calls } = fakeNet({ "HG=F": [{ status: 429 }, { status: 200, body: chart([4]) }] });
    const s = await fetchYahoo(yahooMaterial("copper", "HG=F"), net);
    expect(s.currentPrice).toBe(4);
    expect(calls.map((u) => new URL(u).host)).toEqual(["query1.finance.yahoo.com", "query2.finance.yahoo.com"]);
  });

  it("gives up after three attempts", async () => {
    const { net, calls } = fakeNet({ "HG=F": [{ status: 503 }] });
    await expect(fetchYahoo(yahooMaterial("copper", "HG=F"), net)).rejects.toThrow(/http 503/);
    expect(calls).toHaveLength(3);
  });

  it("does not retry client errors", async () => {
    const { net, calls } = fakeNet({});
    await expect(fetchYahoo(yahooMaterial("copper", "HG=F"), net)).rejects.toThrow(/http 404/);
    expect(calls).toHaveLength(1);
  });
});

describe("refreshPrices", () => {
  const now = () => new Date("2026-03-01T12:00:00Z");
  const prior: PriceFile = {
    version: 1,
    generated_at: "2026-02-01T00:00:00Z",
    series: { copper: [["2026-01-30", 4.5, "yahoo:HG=F"]] },
    refresh: {},
    summary: null,
  };

  it("keeps the previous series and flags the failure when a fetch fails", async () => {
    const { net } = fakeNet({ "HG=F": [{ status: 503 }] });
    const file = await refreshPrices([yahooMaterial("copper", "HG=F")], [prior], net, now);
    expect(file.series.copper).toEqual(prior.series.copper);
    expect(file.refresh.copper).toMatchObject({ ok: false, price_usd: null });
    expect(file.refresh.copper.error).toMatch(/503/);
    expect(file.summary).toMatchObject({ total: 1, ok: 0, failed: 1 });
  });

  it("stops calling Yahoo for the rest of the run once it rate-limits", async () => {
    const { net, calls } = fakeNet({
      "HG=F": [{ status: 429 }],
      "GC=F": [{ status: 200, body: chart([1]) }],
    });
    const file = await refreshPrices(
      [yahooMaterial("copper", "HG=F"), yahooMaterial("gold", "GC=F")],
      [prior],
      net,
      now,
    );
    expect(calls).toHaveLength(3);
    expect(file.refresh.gold).toMatchObject({ ok: false });
    expect(file.refresh.gold.error).toMatch(/rate-limiting/);
    expect(file.series.copper).toEqual(prior.series.copper);
  });

  it("keeps calling Yahoo after a non-429 failure", async () => {
    const { net, calls } = fakeNet({ "GC=F": [{ status: 200, body: chart([1]) }] });
    const file = await refreshPrices(
      [yahooMaterial("copper", "HG=F"), yahooMaterial("gold", "GC=F")],
      [],
      net,
      now,
    );
    expect(calls).toHaveLength(2);
    expect(file.refresh.gold.ok).toBe(true);
  });

  it("merges new history over the previous one", async () => {
    const { net } = fakeNet({ "HG=F": [{ status: 200, body: chart([5, 6], { start: Date.UTC(2026, 1, 27) / 1000 }) }] });
    const file = await refreshPrices([yahooMaterial("copper", "HG=F")], [prior], net, now);
    expect(file.series.copper.map(([d, p]) => [d, p])).toEqual([
      ["2026-01-30", 4.5],
      ["2026-02-27", 5],
      ["2026-02-28", 6],
    ]);
    expect(file.refresh.copper).toMatchObject({ ok: true, price_usd: 6, error: null });
    expect(file.generated_at).toBe("2026-03-01T12:00:00.000Z");
  });

  it("prices cents-quoted futures in dollars", async () => {
    const { net } = fakeNet({ "ZW=F": [{ status: 200, body: chart([540], { currency: "USX" }) }] });
    const file = await refreshPrices([yahooMaterial("wheat", "ZW=F", { unit: "bu" })], [], net, now);
    expect(file.refresh.wheat.ok).toBe(true);
    expect(file.series.wheat[0][1]).toBeCloseTo(5.4);
  });

  it("prices static materials for today and rejects manual ones", async () => {
    const { net, calls } = fakeNet({});
    const cement: Material = { ...yahooMaterial("cement", ""), source_type: "static", source_config: { static_price: 130 } };
    const manual: Material = { ...yahooMaterial("m", ""), source_type: "manual", source_config: {} };
    const inactive: Material = { ...cement, id: "old", is_active: false };
    const file = await refreshPrices([cement, manual, inactive], [], net, now);
    expect(calls).toHaveLength(0);
    expect(file.series.cement).toEqual([["2026-03-01", 130, "static:cement"]]);
    expect(file.refresh.m).toMatchObject({ ok: false });
    expect(file.refresh.m.error).toMatch(/manual source/);
    expect(file.refresh.old).toBeUndefined();
  });
});
