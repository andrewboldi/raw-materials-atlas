import seedJson from "../../seed/materials.json";
import { CATALOG_KEY, createBackend } from "../../src/web/backend";
import type { SeedFile } from "../../src/web/seed";
import type { PriceFile } from "../../src/web/prices";
import type { BomDetailResponse, Material, MaterialDetailResponse, MaterialView, RefreshSummary } from "../../src/types";

const seed = seedJson as SeedFile;
const NOW = new Date("2026-03-02T15:00:00Z");

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

const prices: PriceFile = {
  version: 1,
  generated_at: "2026-03-02T12:00:00.000Z",
  series: {
    copper: [
      ["2026-02-27", 4, "yahoo:HG=F"],
      ["2026-03-02", 5, "yahoo:HG=F"],
    ],
  },
  refresh: {
    copper: { refreshed_at: "2026-03-02T12:00:00.000Z", ok: true, price_usd: 5, error: null },
    gold: { refreshed_at: "2026-03-02T12:00:00.000Z", ok: false, price_usd: null, error: "http 429" },
  },
  summary: null,
};

function make(opts: { storage?: ReturnType<typeof memoryStorage>; prices?: PriceFile | Error } = {}) {
  const storage = opts.storage ?? memoryStorage();
  const loadPrices = vi.fn(async () => {
    if (opts.prices instanceof Error) throw opts.prices;
    return structuredClone(opts.prices ?? prices);
  });
  const b = createBackend({
    seed,
    storage,
    now: () => NOW,
    loadPrices,
    loadKnowledgeSheet: async (p) => `sheet ${p}`,
  });
  const call = <T,>(cmd: string, args?: Record<string, unknown>) => b.handle(cmd, args) as Promise<T>;
  return { b, call, storage, loadPrices };
}

describe("web backend: reads", () => {
  it("lists every active material in category, display_order, name order", async () => {
    const { call } = make();
    const views = await call<MaterialView[]>("list_materials");
    expect(views).toHaveLength(seed.materials.length);
    const keys = views.map((v) => [v.material.category, v.material.display_order, v.material.name] as const);
    const sorted = [...keys].sort((a, b) =>
      a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0),
    );
    expect(keys).toEqual(sorted);
  });

  it("builds views from published prices and the refresh log", async () => {
    const { call } = make();
    const views = await call<MaterialView[]>("list_materials");
    const copper = views.find((v) => v.material.id === "copper")!;
    expect(copper).toMatchObject({
      current_price: 5,
      current_observed_at: "2026-03-02",
      history_points: 2,
      last_refresh_ok: true,
    });
    expect(copper.change_pct_1d).toBeCloseTo(25);
    expect(copper.tags).toEqual([...copper.tags].sort());
    const gold = views.find((v) => v.material.id === "gold")!;
    expect(gold).toMatchObject({ current_price: null, last_refresh_ok: false, last_refresh_error: "http 429" });
  });

  it("prices static materials from the catalog for today", async () => {
    const { call } = make();
    const views = await call<MaterialView[]>("list_materials");
    for (const v of views.filter((x) => x.material.source_type === "static")) {
      const mult = v.material.unit_multiplier || 1;
      expect(v.current_price).toBeCloseTo((v.material.source_config.static_price as number) * mult);
      expect(v.current_observed_at).toBe("2026-03-02");
    }
  });

  it("returns material detail with every seeded relation", async () => {
    const { call } = make();
    const d = await call<MaterialDetailResponse>("get_material_detail", { id: "copper" });
    expect(d.history.map((p) => p.price_usd)).toEqual([4, 5]);
    const seeded = seed.related_materials!.filter((r) => r.material_id === "copper");
    expect(seeded.length).toBeGreaterThan(1);
    expect(d.related).toHaveLength(seeded.length);
    expect(d.suppliers.every((s) => s.material_id === "copper")).toBe(true);
    await expect(call("get_material_detail", { id: "nope" })).rejects.toMatch(/not found/);
  });

  it("searches names case-insensitively", async () => {
    const { call } = make();
    const hits = await call<MaterialView[]>("search_materials", { query: "COPP" });
    expect(hits.map((v) => v.material.id)).toContain("copper");
    expect(hits.every((v) => v.material.name.toLowerCase().includes("copp"))).toBe(true);
  });

  it("prices BOM lines from the latest point", async () => {
    const { call } = make();
    const boms = await call<{ id: string }[]>("list_bom_templates");
    expect(boms.length).toBe(seed.bom_templates!.length);
    for (const { id } of boms) {
      const d = await call<BomDetailResponse>("get_bom_detail", { id });
      const total = d.items.reduce((s, i) => s + (i.line_total ?? 0), 0);
      expect(d.grand_total).toBeCloseTo(total);
      expect(d.as_of).toBe("2026-03-02");
    }
  });

  it("still works when price data cannot be loaded", async () => {
    const { call } = make({ prices: new Error("offline") });
    const views = await call<MaterialView[]>("list_materials");
    expect(views.find((v) => v.material.id === "copper")!.current_price).toBeNull();
    expect(await call("get_last_refresh_time")).toBeNull();
  });

  it("rejects commands the website does not support", async () => {
    const { call } = make();
    await expect(call("upsert_supplier_cmd", {})).rejects.toMatch(/desktop app/);
  });
});

describe("web backend: live polling", () => {
  it("reload_prices picks up new prices and returns when they were published", async () => {
    const { call, loadPrices } = make();
    await call("list_materials");
    const newer = structuredClone(prices);
    newer.generated_at = "2026-03-02T12:15:00.000Z";
    newer.series.copper.push(["2026-03-03", 6, "yahoo:HG=F"]);
    loadPrices.mockResolvedValueOnce(newer);
    expect(await call("reload_prices")).toBe("2026-03-02T12:15:00.000Z");
    const copper = (await call<MaterialView[]>("list_materials")).find((v) => v.material.id === "copper")!;
    expect(copper.current_price).toBe(6);
  });

  it("loads prices once when the first command is a reload", async () => {
    const { call, loadPrices } = make();
    await Promise.all([call("reload_prices"), call("list_tags")]);
    expect(loadPrices).toHaveBeenCalledTimes(1);
    await call("reload_prices");
    expect(loadPrices).toHaveBeenCalledTimes(2);
  });

  it("keeps showing the last prices when a poll fails", async () => {
    const { call, loadPrices } = make();
    await call("list_materials");
    loadPrices.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await call("reload_prices")).toBe(prices.generated_at);
    const copper = (await call<MaterialView[]>("list_materials")).find((v) => v.material.id === "copper")!;
    expect(copper.current_price).toBe(5);
    expect(copper.history_points).toBe(2);
  });
});

describe("web backend: edits", () => {
  it("persists BOM edits across reloads", async () => {
    const storage = memoryStorage();
    const first = make({ storage });
    await first.call("create_bom_template", { template: { id: "mine", name: "Mine", description: null } });
    await first.call("add_bom_item", { item: { bom_id: "mine", material_id: "copper", qty: 2, unit: "lb", notes: null } });
    await first.call("clone_bom_template", { sourceId: "mine", newId: "mine2", newName: "Mine 2" });
    await first.call("update_bom_item", { item: { bom_id: "mine2", material_id: "copper", qty: 3, unit: "lb", notes: null } });

    const second = make({ storage });
    const mine = await second.call<BomDetailResponse>("get_bom_detail", { id: "mine" });
    expect(mine.items).toMatchObject([{ material_id: "copper", qty: 2, current_price: 5, line_total: 10 }]);
    const mine2 = await second.call<BomDetailResponse>("get_bom_detail", { id: "mine2" });
    expect(mine2.grand_total).toBe(15);

    await second.call("remove_bom_item", { bomId: "mine2", materialId: "copper" });
    await second.call("delete_bom_template", { id: "mine" });
    expect((await second.call<{ id: string }[]>("list_bom_templates")).map((t) => t.id)).not.toContain("mine");
    expect((await second.call<BomDetailResponse>("get_bom_detail", { id: "mine2" })).items).toEqual([]);
  });

  it("rejects duplicate BOM ids and unknown materials", async () => {
    const { call } = make();
    await call("create_bom_template", { template: { id: "x", name: "X", description: null } });
    await expect(call("create_bom_template", { template: { id: "x", name: "X", description: null } })).rejects.toMatch(
      /already exists/,
    );
    await expect(
      call("add_bom_item", { item: { bom_id: "x", material_id: "unobtainium", qty: 1, unit: "kg", notes: null } }),
    ).rejects.toMatch(/not found/);
  });

  it("applies an edited static price on refresh", async () => {
    const { call } = make();
    const all = await call<Material[]>("list_all_materials");
    const m = all.find((x) => x.source_type === "static")!;
    await call("upsert_material_cmd", {
      material: { ...m, unit_multiplier: 1, source_config: { ...m.source_config, static_price: 999 } },
    });
    const summary = await call<RefreshSummary>("refresh_all");
    expect(summary.outcomes.find((o) => o.material_id === m.id)).toMatchObject({ ok: true, price: 999 });
    const v = (await call<MaterialView[]>("list_materials")).find((x) => x.material.id === m.id)!;
    expect(v.current_price).toBe(999);
    expect(await call("get_last_refresh_time")).toBe(summary.finished_at);
  });

  it("refresh re-downloads published prices", async () => {
    const { call, loadPrices } = make();
    await call("list_materials");
    await call("refresh_all");
    expect(loadPrices).toHaveBeenCalledTimes(2);
  });

  it("cascades a material delete and updates tags", async () => {
    const { call } = make();
    const bom = seed.bom_templates!.find((b) => b.items?.length)!;
    const victim = bom.items![0].material_id;
    await call("delete_material_cmd", { id: victim });
    expect((await call<Material[]>("list_all_materials")).some((m) => m.id === victim)).toBe(false);
    const d = await call<BomDetailResponse>("get_bom_detail", { id: bom.id });
    expect(d.items.some((i) => i.material_id === victim)).toBe(false);

    await call("set_material_tags_cmd", { materialId: "copper", tagIds: ["precious"] });
    expect((await call<MaterialDetailResponse>("get_material_detail", { id: "copper" })).tags).toEqual(["precious"]);
    await expect(call("set_material_tags_cmd", { materialId: "copper", tagIds: ["nope"] })).rejects.toMatch(/not found/);
  });

  it("only stores a catalog once something is edited, and can reset it", async () => {
    const { b, call, storage } = make();
    await call("list_materials");
    expect(storage.getItem(CATALOG_KEY)).toBeNull();
    expect(b.hasLocalEdits()).toBe(false);
    await call("delete_material_cmd", { id: "copper" });
    expect(b.hasLocalEdits()).toBe(true);
    b.resetLocalEdits();
    expect(b.hasLocalEdits()).toBe(false);
    expect((await call<Material[]>("list_all_materials")).some((m) => m.id === "copper")).toBe(true);
  });
});
