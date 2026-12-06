import { create } from "zustand";
import { isTauri } from "./platform";
import type { BomDetailResponse, BomTemplate, Material, MaterialView, RefreshSummary, Tag } from "./types";
import {
  deleteBomTemplate,
  deleteMaterial,
  getBomDetail,
  getLastRefreshTime,
  listAllMaterials,
  listBomTemplates,
  listMaterials,
  listTags,
  refreshAll,
  reloadPrices,
  searchMaterials as searchMaterialsApi,
  upsertMaterial,
} from "./api";

interface AppStore {
  materials: MaterialView[];
  tags: Tag[];
  activeTagFilters: Set<string>;
  selectedMaterialId: string | null;
  isRefreshing: boolean;
  lastRefreshSummary: RefreshSummary | null;
  /** When the prices on screen were last updated at their source. */
  pricesUpdatedAt: string | null;
  error: string | null;

  // Search
  searchQuery: string;
  searchResults: MaterialView[];
  searchMaterials: (query: string) => Promise<void>;
  clearSearch: () => void;

  // Catalog
  allMaterials: Material[];
  loadAllMaterials: () => Promise<void>;
  saveMaterial: (m: Material) => Promise<void>;
  removeMaterial: (id: string) => Promise<void>;

  // BOM
  bomTemplates: BomTemplate[];
  selectedBomId: string | null;
  bomDetail: BomDetailResponse | null;
  loadBomTemplates: () => Promise<void>;
  selectBom: (id: string | null) => void;
  loadBomDetail: (id: string) => Promise<void>;
  removeBomTemplate: (id: string) => Promise<void>;

  loadMaterials: () => Promise<void>;
  loadTags: () => Promise<void>;
  toggleTagFilter: (tagId: string) => void;
  clearTagFilters: () => void;
  selectMaterial: (id: string | null) => void;
  triggerRefresh: () => Promise<void>;
  /** Picks up new prices without a page reload (called on a timer). */
  pollPrices: () => Promise<void>;
}

export const useAppStore = create<AppStore>((set, get) => ({
  materials: [],
  tags: [],
  activeTagFilters: new Set(),
  selectedMaterialId: null,
  isRefreshing: false,
  lastRefreshSummary: null,
  pricesUpdatedAt: null,
  error: null,
  searchQuery: "",
  searchResults: [],
  allMaterials: [],
  bomTemplates: [],
  selectedBomId: null,
  bomDetail: null,

  loadMaterials: async () => {
    try {
      const materials = await listMaterials();
      set({ materials, error: null });
    } catch (e) {
      set({ error: String(e) });
    }
  },

  loadTags: async () => {
    try {
      const tags = await listTags();
      set({ tags });
    } catch (e) {
      set({ error: String(e) });
    }
  },

  toggleTagFilter: (tagId: string) => {
    const current = get().activeTagFilters;
    const next = new Set(current);
    if (next.has(tagId)) {
      next.delete(tagId);
    } else {
      next.add(tagId);
    }
    set({ activeTagFilters: next });
  },

  clearTagFilters: () => {
    set({ activeTagFilters: new Set() });
  },

  selectMaterial: (id: string | null) => {
    set({ selectedMaterialId: id });
  },

  searchMaterials: async (query: string) => {
    set({ searchQuery: query });
    if (!query.trim()) {
      set({ searchResults: [] });
      return;
    }
    try {
      const searchResults = await searchMaterialsApi(query);
      set({ searchResults });
    } catch {
      set({ searchResults: [] });
    }
  },

  clearSearch: () => {
    set({ searchQuery: "", searchResults: [] });
  },

  triggerRefresh: async () => {
    if (get().isRefreshing) return;
    set({ isRefreshing: true, error: null });
    try {
      const summary = await refreshAll();
      set({ lastRefreshSummary: summary, pricesUpdatedAt: summary.finished_at });
      await get().loadMaterials();
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ isRefreshing: false });
    }
  },

  pollPrices: async () => {
    try {
      const publishedAt = isTauri ? await getLastRefreshTime() : await reloadPrices();
      await get().loadMaterials();
      const latestRefresh = get()
        .materials.map((m) => m.last_refresh_at)
        .filter((t): t is string => t !== null)
        .sort()
        .at(-1);
      set({ pricesUpdatedAt: publishedAt ?? latestRefresh ?? null });
    } catch {
      // Keep showing the last prices; the next poll tries again.
    }
  },

  // Catalog
  loadAllMaterials: async () => {
    try {
      const allMaterials = await listAllMaterials();
      set({ allMaterials });
    } catch (e) {
      set({ error: String(e) });
    }
  },

  saveMaterial: async (m: Material) => {
    await upsertMaterial(m);
    await get().loadAllMaterials();
    await get().loadMaterials();
  },

  removeMaterial: async (id: string) => {
    await deleteMaterial(id);
    await get().loadAllMaterials();
    await get().loadMaterials();
  },

  // BOM
  loadBomTemplates: async () => {
    try {
      const bomTemplates = await listBomTemplates();
      set({ bomTemplates });
    } catch (e) {
      set({ error: String(e) });
    }
  },

  selectBom: (id: string | null) => {
    set({ selectedBomId: id, bomDetail: null });
    if (id) get().loadBomDetail(id);
  },

  loadBomDetail: async (id: string) => {
    try {
      const bomDetail = await getBomDetail(id);
      set({ bomDetail });
    } catch (e) {
      set({ error: String(e) });
    }
  },

  removeBomTemplate: async (id: string) => {
    await deleteBomTemplate(id);
    set({ selectedBomId: null, bomDetail: null });
    await get().loadBomTemplates();
  },
}));
