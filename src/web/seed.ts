// Turns seed/materials.json into the in-memory catalog the web backend serves,
// applying the same defaults as src-tauri/src/seed.rs.
//
// Also used by scripts/fetch_prices.ts (Node type stripping): no runtime imports.

import type {
  BomItem,
  BomTemplate,
  Category,
  Certification,
  IndustryUse,
  Material,
  MaterialSpec,
  PriceTier,
  RelatedMaterial,
  SourceType,
  Supplier,
  Tag,
} from "../types";

type Opt<T> = T | null | undefined;

export interface SeedMaterial {
  id: string;
  parent_id?: Opt<string>;
  name: string;
  category: string;
  unit: string;
  source_type: string;
  source_config: Record<string, unknown>;
  knowledge_path?: Opt<string>;
  is_active?: boolean;
  display_order?: number;
  unit_multiplier?: number;
  tags?: string[];
  subcategory?: Opt<string>;
  description?: Opt<string>;
}

export interface SeedFile {
  materials: SeedMaterial[];
  tags?: Tag[];
  material_tags?: { material_id: string; tags: string[] }[];
  suppliers?: {
    material_id: string;
    name: string;
    url: string;
    min_order_qty?: Opt<number>;
    min_order_unit?: Opt<string>;
    min_order_usd?: Opt<number>;
    notes?: Opt<string>;
  }[];
  industry_uses?: {
    material_id: string;
    company?: Opt<string>;
    product?: Opt<string>;
    role?: Opt<string>;
    reference_url?: Opt<string>;
  }[];
  related_materials?: {
    material_id: string;
    related_id: string;
    relation: string;
    notes?: Opt<string>;
  }[];
  bom_templates?: {
    id: string;
    name: string;
    description?: Opt<string>;
    items?: { material_id: string; qty: number; unit: string; notes?: Opt<string> }[];
  }[];
  price_tiers?: {
    material_id: string;
    min_qty: number;
    max_qty?: Opt<number>;
    unit: string;
    price_usd: number;
    notes?: Opt<string>;
  }[];
  certifications?: {
    material_id: string;
    name: string;
    standard?: Opt<string>;
    notes?: Opt<string>;
  }[];
}

/** Everything the desktop DB holds except prices and the refresh log. */
export interface Catalog {
  materials: Material[];
  tags: Tag[];
  materialTags: Record<string, string[]>;
  suppliers: Supplier[];
  industryUses: IndustryUse[];
  related: RelatedMaterial[];
  bomTemplates: BomTemplate[];
  bomItems: BomItem[];
  specs: MaterialSpec[];
  priceTiers: PriceTier[];
  certifications: Certification[];
}

export function materialFromSeed(sm: SeedMaterial): Material {
  return {
    id: sm.id,
    parent_id: sm.parent_id ?? null,
    name: sm.name,
    category: sm.category as Category,
    unit: sm.unit,
    source_type: sm.source_type as SourceType,
    source_config: sm.source_config,
    knowledge_path: sm.knowledge_path ?? null,
    is_active: sm.is_active ?? true,
    display_order: sm.display_order ?? 0,
    unit_multiplier: sm.unit_multiplier ?? 1,
    image_path: null,
    subcategory: sm.subcategory ?? null,
    description: sm.description ?? null,
  };
}

export function catalogFromSeed(seed: SeedFile): Catalog {
  let nextId = 1;
  const materialTags: Record<string, string[]> = {};
  for (const sm of seed.materials) {
    if (sm.tags?.length) materialTags[sm.id] = [...sm.tags];
  }
  for (const link of seed.material_tags ?? []) materialTags[link.material_id] = [...link.tags];

  // The seed lists several relations for some materials (e.g. copper); keep them all.
  const related: RelatedMaterial[] = [];
  for (const r of seed.related_materials ?? []) {
    if (related.some((x) => x.material_id === r.material_id && x.related_id === r.related_id)) {
      continue;
    }
    related.push({
      material_id: r.material_id,
      related_id: r.related_id,
      relation: r.relation,
      notes: r.notes ?? null,
    });
  }

  const bomItems: BomItem[] = [];
  for (const b of seed.bom_templates ?? []) {
    for (const i of b.items ?? []) {
      const item = { bom_id: b.id, material_id: i.material_id, qty: i.qty, unit: i.unit, notes: i.notes ?? null };
      const at = bomItems.findIndex((x) => x.bom_id === b.id && x.material_id === i.material_id);
      if (at >= 0) bomItems[at] = item;
      else bomItems.push(item);
    }
  }

  return {
    materials: seed.materials.map(materialFromSeed),
    tags: (seed.tags ?? []).map((t) => ({ ...t })),
    materialTags,
    suppliers: (seed.suppliers ?? []).map((s) => ({
      id: nextId++,
      material_id: s.material_id,
      name: s.name,
      url: s.url,
      min_order_qty: s.min_order_qty ?? null,
      min_order_unit: s.min_order_unit ?? null,
      min_order_usd: s.min_order_usd ?? null,
      notes: s.notes ?? null,
      lead_time_days: null,
      lead_time_notes: null,
    })),
    industryUses: (seed.industry_uses ?? []).map((u) => ({
      id: nextId++,
      material_id: u.material_id,
      company: u.company ?? null,
      product: u.product ?? null,
      role: u.role ?? null,
      reference_url: u.reference_url ?? null,
    })),
    related,
    bomTemplates: (seed.bom_templates ?? []).map((b) => ({
      id: b.id,
      name: b.name,
      description: b.description ?? null,
    })),
    bomItems,
    specs: [],
    priceTiers: (seed.price_tiers ?? []).map((t) => ({
      id: nextId++,
      material_id: t.material_id,
      supplier_id: null,
      min_qty: t.min_qty,
      max_qty: t.max_qty ?? null,
      unit: t.unit,
      price_usd: t.price_usd,
      notes: t.notes ?? null,
    })),
    certifications: (seed.certifications ?? []).map((c) => ({
      id: nextId++,
      material_id: c.material_id,
      name: c.name,
      standard: c.standard ?? null,
      notes: c.notes ?? null,
    })),
  };
}
