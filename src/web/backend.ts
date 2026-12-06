// Browser stand-in for the Tauri backend (src-tauri/src/commands.rs), used when
// the app runs as a website. Serves the commands the UI calls from:
//   - the catalog in seed/materials.json, with the visitor's edits kept in localStorage;
//   - prices from the Cloudflare Worker in worker/, or the copy published with the site
//     (see src/web/instance.ts).

import type {
  BomDetailResponse,
  BomItem,
  BomItemView,
  BomTemplate,
  Material,
  MaterialDetailResponse,
  MaterialView,
  PricePoint,
  RefreshOutcome,
  RefreshSummary,
  Tag,
} from "../types";
import { catalogFromSeed, type Catalog, type SeedFile } from "./seed";
import {
  emptyPriceFile,
  mergeSeries,
  staticSeries,
  toUsd,
  seriesToTuples,
  utcDate,
  type PriceFile,
  type PriceTuple,
  type RefreshEntry,
} from "./prices";
import { ONE_YEAR_DAYS, changePct1d, zScore1y } from "./stats";

export const CATALOG_KEY = "rma.catalog.v1";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export interface BackendDeps {
  seed: SeedFile;
  storage: Storage | null;
  loadPrices: () => Promise<PriceFile>;
  loadKnowledgeSheet: (path: string) => Promise<string>;
  now: () => Date;
}

type Args = Record<string, unknown>;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function createBackend(deps: BackendDeps) {
  let catalog: Catalog = loadCatalog();
  let published: PriceFile = emptyPriceFile();
  let series = new Map<string, PriceTuple[]>();
  let refreshLog = new Map<string, RefreshEntry>();
  let lastFullRefresh: string | null = null;
  let loading: Promise<void> | null = null;

  function loadCatalog(): Catalog {
    const saved = deps.storage?.getItem(CATALOG_KEY);
    if (saved) {
      try {
        return JSON.parse(saved) as Catalog;
      } catch {
        // Corrupt entry: fall back to the published catalog.
      }
    }
    return catalogFromSeed(deps.seed);
  }

  function saveCatalog() {
    deps.storage?.setItem(CATALOG_KEY, JSON.stringify(catalog));
  }

  /** Loads published prices; when that fails, keeps the prices already loaded (none on first load). */
  async function loadPublished() {
    try {
      published = await deps.loadPrices();
    } catch (e) {
      console.warn("price data unavailable:", e);
    }
    series = new Map(Object.entries(published.series));
    refreshLog = new Map(Object.entries(published.refresh));
    // Static prices come from the catalog, so a visitor's edits show up (the
    // desktop app does the same on its startup refresh).
    refreshStatic(false);
  }

  function ensureLoaded(): Promise<void> {
    loading ??= loadPublished();
    return loading;
  }

  /** Re-price static materials for today; returns outcomes for those materials. */
  function refreshStatic(log: boolean): Map<string, RefreshOutcome> {
    const outcomes = new Map<string, RefreshOutcome>();
    const now = deps.now();
    for (const m of activeMaterials()) {
      if (m.source_type !== "static") continue;
      let outcome: RefreshOutcome;
      try {
        const s = toUsd(staticSeries(m, utcDate(now)));
        series.set(m.id, mergeSeries(series.get(m.id), seriesToTuples(s, m.unit_multiplier)));
        const mult = m.unit_multiplier !== 0 ? m.unit_multiplier : 1;
        outcome = { material_id: m.id, ok: true, price: s.currentPrice * mult, error: null, history_inserted: 0 };
      } catch (e) {
        outcome = { material_id: m.id, ok: false, price: null, error: String((e as Error).message ?? e), history_inserted: 0 };
      }
      outcomes.set(m.id, outcome);
      if (log) {
        refreshLog.set(m.id, {
          refreshed_at: now.toISOString(),
          ok: outcome.ok,
          price_usd: outcome.price,
          error: outcome.error,
        });
      }
    }
    return outcomes;
  }

  // ── Queries (db.rs) ──────────────────────────────────────────────────

  function sortMaterials(ms: Material[]): Material[] {
    return [...ms].sort(
      (a, b) =>
        cmp(a.category, b.category) || a.display_order - b.display_order || cmp(a.name, b.name),
    );
  }

  function activeMaterials(): Material[] {
    return sortMaterials(catalog.materials.filter((m) => m.is_active));
  }

  function getMaterial(id: string): Material | undefined {
    return catalog.materials.find((m) => m.id === id);
  }

  function history(id: string): PricePoint[] {
    return (series.get(id) ?? []).map(([d, p, s]) => ({
      material_id: id,
      observed_at: d,
      price_usd: p,
      source: s,
    }));
  }

  function tagsFor(id: string): string[] {
    return [...(catalog.materialTags[id] ?? [])].sort(cmp);
  }

  function buildViews(): MaterialView[] {
    return activeMaterials().map((m) => {
      const h = history(m.id).slice(-ONE_YEAR_DAYS);
      const prices = h.map((p) => p.price_usd);
      const last = h[h.length - 1];
      const r = refreshLog.get(m.id);
      return {
        material: m,
        current_price: last?.price_usd ?? null,
        current_observed_at: last?.observed_at ?? null,
        change_pct_1d: changePct1d(prices),
        z_score_1y: zScore1y(prices),
        history_points: h.length,
        last_refresh_at: r?.refreshed_at ?? null,
        last_refresh_ok: r?.ok ?? true,
        last_refresh_error: r?.error ?? null,
        tags: tagsFor(m.id),
      };
    });
  }

  function materialDetail(id: string): MaterialDetailResponse {
    const material = getMaterial(id);
    if (!material) throw `not found: material ${id}`;
    const h = history(id);
    const prices = h.map((p) => p.price_usd);
    const r = refreshLog.get(id);
    const of = <T extends { material_id: string }>(xs: T[]) => xs.filter((x) => x.material_id === id);
    return {
      material,
      history: h,
      suppliers: of(catalog.suppliers).sort(
        (a, b) => (a.min_order_usd ?? 1e12) - (b.min_order_usd ?? 1e12) || cmp(a.name, b.name),
      ),
      industry_uses: of(catalog.industryUses).sort(
        (a, b) => cmp(a.company ?? "", b.company ?? "") || cmp(a.product ?? "", b.product ?? ""),
      ),
      related: of(catalog.related).sort(
        (a, b) => cmp(a.relation, b.relation) || cmp(a.related_id, b.related_id),
      ),
      tags: tagsFor(id),
      z_score_1y: zScore1y(prices),
      change_pct_1d: changePct1d(prices),
      variants: material.parent_id === null ? activeMaterials().filter((m) => m.parent_id === id) : [],
      last_refresh_at: r?.refreshed_at ?? null,
      last_refresh_ok: r?.ok ?? true,
      last_refresh_error: r?.error ?? null,
      specs: of(catalog.specs).sort((a, b) => a.sort_order - b.sort_order || cmp(a.spec_key, b.spec_key)),
      price_tiers: of(catalog.priceTiers).sort((a, b) => a.min_qty - b.min_qty),
      certifications: of(catalog.certifications).sort((a, b) => cmp(a.name, b.name)),
    };
  }

  function bomDetail(id: string): BomDetailResponse {
    const template = catalog.bomTemplates.find((t) => t.id === id);
    if (!template) throw `not found: bom template ${id}`;
    const items: BomItemView[] = [];
    for (const it of catalog.bomItems) {
      if (it.bom_id !== id) continue;
      const m = getMaterial(it.material_id);
      if (!m) continue;
      const s = series.get(it.material_id);
      const price = s?.length ? s[s.length - 1][1] : null;
      items.push({
        ...it,
        material_name: m.name,
        current_price: price,
        line_total: price === null ? null : price * it.qty,
      });
    }
    items.sort((a, b) => cmp(a.material_name, b.material_name));
    const grand_total = items.reduce((sum, i) => sum + (i.line_total ?? 0), 0);
    return { template, items, grand_total, as_of: utcDate(deps.now()) };
  }

  async function refreshAll(): Promise<RefreshSummary> {
    const started = deps.now().toISOString();
    loading = loadPublished();
    await loading;
    const statics = refreshStatic(true);
    const outcomes: RefreshOutcome[] = activeMaterials().map((m) => {
      const s = statics.get(m.id);
      if (s) return s;
      const r = published.refresh[m.id];
      if (!r) {
        return {
          material_id: m.id,
          ok: false,
          price: null,
          error: "no published price yet: market prices are fetched by the site's scheduled update",
          history_inserted: 0,
        };
      }
      return { material_id: m.id, ok: r.ok, price: r.price_usd, error: r.error, history_inserted: 0 };
    });
    const ok = outcomes.filter((o) => o.ok).length;
    const finished = deps.now().toISOString();
    lastFullRefresh = finished;
    return { started_at: started, finished_at: finished, total: outcomes.length, ok, failed: outcomes.length - ok, outcomes };
  }

  // ── Mutations (db.rs), mirroring SQLite's cascades and constraints ───

  function mutate(fn: () => void) {
    fn();
    saveCatalog();
  }

  function deleteMaterial(id: string) {
    const c = catalog;
    const supplierIds = new Set(c.suppliers.filter((s) => s.material_id === id).map((s) => s.id));
    c.materials = c.materials
      .filter((m) => m.id !== id)
      .map((m) => (m.parent_id === id ? { ...m, parent_id: null } : m));
    delete c.materialTags[id];
    c.suppliers = c.suppliers.filter((s) => s.material_id !== id);
    c.industryUses = c.industryUses.filter((u) => u.material_id !== id);
    c.related = c.related.filter((r) => r.material_id !== id && r.related_id !== id);
    c.bomItems = c.bomItems.filter((i) => i.material_id !== id);
    c.specs = c.specs.filter((s) => s.material_id !== id);
    c.priceTiers = c.priceTiers.filter(
      (t) => t.material_id !== id && !(t.supplier_id !== null && supplierIds.has(t.supplier_id)),
    );
    c.certifications = c.certifications.filter((x) => x.material_id !== id);
    series.delete(id);
    refreshLog.delete(id);
  }

  function addBomItem(item: BomItem) {
    if (!catalog.bomTemplates.some((t) => t.id === item.bom_id)) throw `not found: bom template ${item.bom_id}`;
    if (!getMaterial(item.material_id)) throw `not found: material ${item.material_id}`;
    const at = catalog.bomItems.findIndex(
      (i) => i.bom_id === item.bom_id && i.material_id === item.material_id,
    );
    if (at >= 0) catalog.bomItems[at] = { ...item };
    else catalog.bomItems.push({ ...item });
  }

  async function handle(cmd: string, args: Args = {}): Promise<unknown> {
    // A reload that arrives before anything has loaded is itself the first load.
    const firstLoad = loading === null;
    await ensureLoaded();
    switch (cmd) {
      case "list_materials":
        return buildViews();
      case "get_material_detail":
        return materialDetail(args.id as string);
      case "list_tags":
        return [...catalog.tags].sort((a: Tag, b: Tag) => cmp(a.label, b.label));
      case "refresh_all":
        return refreshAll();
      case "get_last_refresh_time":
        return lastFullRefresh ?? (published.generated_at || null);
      case "reload_prices":
        if (!firstLoad) {
          loading = loadPublished();
          await loading;
        }
        return published.generated_at || null;
      case "search_materials": {
        const q = String(args.query).toLowerCase();
        const ids = new Set(
          catalog.materials.filter((m) => m.name.toLowerCase().includes(q)).map((m) => m.id),
        );
        return buildViews().filter((v) => ids.has(v.material.id));
      }
      case "read_knowledge_sheet":
        return deps.loadKnowledgeSheet(args.path as string);
      case "list_all_materials":
        return sortMaterials(catalog.materials);
      case "upsert_material_cmd": {
        const m = { ...(args.material as Material) };
        return mutate(() => {
          const at = catalog.materials.findIndex((x) => x.id === m.id);
          if (at >= 0) catalog.materials[at] = m;
          else catalog.materials.push(m);
        });
      }
      case "delete_material_cmd":
        return mutate(() => deleteMaterial(args.id as string));
      case "set_material_tags_cmd": {
        const tagIds = args.tagIds as string[];
        const unknown = tagIds.find((t) => !catalog.tags.some((x) => x.id === t));
        if (unknown) throw `not found: tag ${unknown}`;
        return mutate(() => {
          catalog.materialTags[args.materialId as string] = [...new Set(tagIds)];
        });
      }
      case "list_bom_templates":
        return [...catalog.bomTemplates].sort((a, b) => cmp(a.name, b.name));
      case "get_bom_detail":
        return bomDetail(args.id as string);
      case "create_bom_template": {
        const t = args.template as BomTemplate;
        if (catalog.bomTemplates.some((x) => x.id === t.id)) throw `a BOM with id "${t.id}" already exists`;
        return mutate(() => catalog.bomTemplates.push({ ...t }));
      }
      case "clone_bom_template": {
        const { sourceId, newId, newName } = args as { sourceId: string; newId: string; newName: string };
        const src = catalog.bomTemplates.find((t) => t.id === sourceId);
        if (!src) return;
        if (catalog.bomTemplates.some((x) => x.id === newId)) throw `a BOM with id "${newId}" already exists`;
        return mutate(() => {
          catalog.bomTemplates.push({ id: newId, name: newName, description: src.description });
          for (const i of catalog.bomItems.filter((x) => x.bom_id === sourceId)) {
            catalog.bomItems.push({ ...i, bom_id: newId });
          }
        });
      }
      case "delete_bom_template":
        return mutate(() => {
          catalog.bomTemplates = catalog.bomTemplates.filter((t) => t.id !== args.id);
          catalog.bomItems = catalog.bomItems.filter((i) => i.bom_id !== args.id);
        });
      case "add_bom_item":
        return mutate(() => addBomItem(args.item as BomItem));
      case "update_bom_item": {
        const item = args.item as BomItem;
        return mutate(() => {
          const at = catalog.bomItems.findIndex(
            (i) => i.bom_id === item.bom_id && i.material_id === item.material_id,
          );
          if (at >= 0) catalog.bomItems[at] = { ...item };
        });
      }
      case "remove_bom_item":
        return mutate(() => {
          catalog.bomItems = catalog.bomItems.filter(
            (i) => !(i.bom_id === args.bomId && i.material_id === args.materialId),
          );
        });
      default:
        throw `"${cmd}" is only available in the desktop app`;
    }
  }

  return {
    handle,
    hasLocalEdits: () => deps.storage?.getItem(CATALOG_KEY) != null,
    resetLocalEdits: () => {
      deps.storage?.removeItem(CATALOG_KEY);
      catalog = catalogFromSeed(deps.seed);
      loading = null;
    },
  };
}
