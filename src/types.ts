export type Category =
  | "metals"
  | "electronics"
  | "construction"
  | "polymers"
  | "chemicals";

export type SourceType =
  | "yahoo"
  | "alpha_vantage"
  | "westmetall"
  | "trading_economics"
  | "digikey"
  | "mouser"
  | "scrape_mcmaster"
  | "scrape_home_depot"
  | "static"
  | "manual";

export interface Material {
  id: string;
  parent_id: string | null;
  name: string;
  category: Category;
  unit: string;
  source_type: SourceType;
  source_config: Record<string, unknown>;
  knowledge_path: string | null;
  is_active: boolean;
  display_order: number;
  unit_multiplier: number;
  image_path: string | null;
  subcategory: string | null;
  description: string | null;
}

export interface PricePoint {
  material_id: string;
  observed_at: string;
  price_usd: number;
  source: string;
}

export interface MaterialView {
  material: Material;
  current_price: number | null;
  current_observed_at: string | null;
  change_pct_1d: number | null;
  z_score_1y: number | null;
  history_points: number;
  last_refresh_at: string | null;
  last_refresh_ok: boolean;
  last_refresh_error: string | null;
  tags: string[];
}

export interface Tag {
  id: string;
  label: string;
  color: string;
}

export interface Supplier {
  id: number;
  material_id: string;
  name: string;
  url: string;
  min_order_qty: number | null;
  min_order_unit: string | null;
  min_order_usd: number | null;
  notes: string | null;
  lead_time_days: number | null;
  lead_time_notes: string | null;
}

export interface MaterialSpec {
  material_id: string;
  spec_key: string;
  spec_value: string;
  spec_unit: string | null;
  sort_order: number;
}

export interface PriceTier {
  id: number;
  material_id: string;
  supplier_id: number | null;
  min_qty: number;
  max_qty: number | null;
  unit: string;
  price_usd: number;
  notes: string | null;
}

export interface Certification {
  id: number;
  material_id: string;
  name: string;
  standard: string | null;
  notes: string | null;
}

export interface IndustryUse {
  id: number;
  material_id: string;
  company: string | null;
  product: string | null;
  role: string | null;
  reference_url: string | null;
}

export interface RelatedMaterial {
  material_id: string;
  related_id: string;
  relation: string;
  notes: string | null;
}

export interface MaterialDetailResponse {
  material: Material;
  history: PricePoint[];
  suppliers: Supplier[];
  industry_uses: IndustryUse[];
  related: RelatedMaterial[];
  tags: string[];
  z_score_1y: number | null;
  change_pct_1d: number | null;
  variants: Material[];
  last_refresh_at: string | null;
  last_refresh_ok: boolean;
  last_refresh_error: string | null;
  specs: MaterialSpec[];
  price_tiers: PriceTier[];
  certifications: Certification[];
}

export interface BomTemplate {
  id: string;
  name: string;
  description: string | null;
}

export interface BomItem {
  bom_id: string;
  material_id: string;
  qty: number;
  unit: string;
  notes: string | null;
}

export interface BomItemView {
  bom_id: string;
  material_id: string;
  material_name: string;
  qty: number;
  unit: string;
  notes: string | null;
  current_price: number | null;
  line_total: number | null;
}

export interface BomDetailResponse {
  template: BomTemplate;
  items: BomItemView[];
  grand_total: number;
  as_of: string;
}

export interface RefreshOutcome {
  material_id: string;
  ok: boolean;
  price: number | null;
  error: string | null;
  history_inserted: number;
}

export interface RefreshSummary {
  started_at: string;
  finished_at: string;
  total: number;
  ok: number;
  failed: number;
  outcomes: RefreshOutcome[];
}

export type ZBucket =
  | "strong_cheap"
  | "cheap"
  | "neutral"
  | "expensive"
  | "strong_expensive"
  | "insufficient";

export function classifyZ(z: number | null): ZBucket {
  if (z === null) return "insufficient";
  if (z <= -1.5) return "strong_cheap";
  if (z <= -0.5) return "cheap";
  if (z < 0.5) return "neutral";
  if (z < 1.5) return "expensive";
  return "strong_expensive";
}

export const Z_COLORS: Record<ZBucket, string> = {
  strong_cheap: "bg-z-strong-cheap",
  cheap: "bg-z-cheap",
  neutral: "bg-z-neutral",
  expensive: "bg-z-expensive",
  strong_expensive: "bg-z-strong-expensive",
  insufficient: "bg-surface",
};

export type ColumnGroup = 0 | 1 | 2;

export function categoryColumn(cat: Category): ColumnGroup {
  switch (cat) {
    case "metals":
      return 0;
    case "electronics":
    case "polymers":
      return 1;
    case "construction":
    case "chemicals":
      return 2;
  }
}

export const COLUMN_HEADERS: Record<ColumnGroup, string> = {
  0: "Metals",
  1: "Electronics & Polymers",
  2: "Construction & Chemicals",
};

export function formatPrice(price: number | null, unit: string): string {
  if (price === null) return "—";
  if (price >= 10000) return `$${(price / 1000).toFixed(1)}k/${unit}`;
  if (price >= 100) return `$${price.toFixed(0)}/${unit}`;
  if (price >= 1) return `$${price.toFixed(2)}/${unit}`;
  if (price >= 0.01) return `$${price.toFixed(3)}/${unit}`;
  return `$${price.toFixed(4)}/${unit}`;
}

export function formatChangePct(pct: number | null): string {
  if (pct === null) return "";
  const sign = pct >= 0 ? "+" : "";
  return `${sign}${pct.toFixed(1)}%`;
}
