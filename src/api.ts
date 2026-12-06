import { invoke } from "./platform";
import type {
  BomDetailResponse,
  BomItem,
  BomTemplate,
  Certification,
  IndustryUse,
  Material,
  MaterialDetailResponse,
  MaterialSpec,
  MaterialView,
  PricePoint,
  PriceTier,
  RefreshSummary,
  RelatedMaterial,
  Supplier,
  Tag,
  RefreshOutcome,
} from "./types";

export async function listMaterials(): Promise<MaterialView[]> {
  return invoke<MaterialView[]>("list_materials");
}

export async function getMaterialDetail(
  id: string,
): Promise<MaterialDetailResponse> {
  return invoke<MaterialDetailResponse>("get_material_detail", { id });
}

export async function listTags(): Promise<Tag[]> {
  return invoke<Tag[]>("list_tags");
}

export async function refreshAll(): Promise<RefreshSummary> {
  return invoke<RefreshSummary>("refresh_all");
}

export async function refreshOne(id: string): Promise<RefreshOutcome> {
  return invoke<RefreshOutcome>("refresh_one", { id });
}

export async function getPriceHistory(
  id: string,
  maxDays?: number,
): Promise<PricePoint[]> {
  return invoke<PricePoint[]>("get_price_history", {
    id,
    maxDays: maxDays ?? null,
  });
}

export async function getLastRefreshTime(): Promise<string | null> {
  return invoke<string | null>("get_last_refresh_time");
}

/** Website only: re-download published prices; returns when they were published. */
export async function reloadPrices(): Promise<string | null> {
  return invoke<string | null>("reload_prices");
}

export async function readKnowledgeSheet(path: string): Promise<string> {
  return invoke<string>("read_knowledge_sheet", { path });
}

// ── Catalog CRUD ──────────────────────────────────────────────────────

export async function listAllMaterials(): Promise<Material[]> {
  return invoke<Material[]>("list_all_materials");
}

export async function upsertMaterial(material: Material): Promise<void> {
  return invoke<void>("upsert_material_cmd", { material });
}

export async function deleteMaterial(id: string): Promise<void> {
  return invoke<void>("delete_material_cmd", { id });
}

export async function upsertSupplier(supplier: Supplier): Promise<number> {
  return invoke<number>("upsert_supplier_cmd", { supplier });
}

export async function deleteSupplier(id: number): Promise<void> {
  return invoke<void>("delete_supplier_cmd", { id });
}

export async function upsertIndustryUse(useEntry: IndustryUse): Promise<number> {
  return invoke<number>("upsert_industry_use_cmd", { useEntry });
}

export async function deleteIndustryUse(id: number): Promise<void> {
  return invoke<void>("delete_industry_use_cmd", { id });
}

export async function setRelatedMaterials(
  materialId: string,
  related: RelatedMaterial[],
): Promise<void> {
  return invoke<void>("set_related_materials_cmd", { materialId, related });
}

export async function upsertTag(tag: Tag): Promise<void> {
  return invoke<void>("upsert_tag_cmd", { tag });
}

export async function setMaterialTags(
  materialId: string,
  tagIds: string[],
): Promise<void> {
  return invoke<void>("set_material_tags_cmd", { materialId, tagIds });
}

// ── BOM ───────────────────────────────────────────────────────────────

export async function listBomTemplates(): Promise<BomTemplate[]> {
  return invoke<BomTemplate[]>("list_bom_templates");
}

export async function getBomDetail(id: string): Promise<BomDetailResponse> {
  return invoke<BomDetailResponse>("get_bom_detail", { id });
}

export async function createBomTemplate(template: BomTemplate): Promise<void> {
  return invoke<void>("create_bom_template", { template });
}

export async function cloneBomTemplate(
  sourceId: string,
  newId: string,
  newName: string,
): Promise<void> {
  return invoke<void>("clone_bom_template", { sourceId, newId, newName });
}

export async function updateBomTemplate(template: BomTemplate): Promise<void> {
  return invoke<void>("update_bom_template", { template });
}

export async function deleteBomTemplate(id: string): Promise<void> {
  return invoke<void>("delete_bom_template", { id });
}

export async function addBomItem(item: BomItem): Promise<void> {
  return invoke<void>("add_bom_item", { item });
}

export async function updateBomItem(item: BomItem): Promise<void> {
  return invoke<void>("update_bom_item", { item });
}

export async function removeBomItem(
  bomId: string,
  materialId: string,
): Promise<void> {
  return invoke<void>("remove_bom_item", { bomId, materialId });
}

// ── V2: Search, Specs, Tiers, Certifications ─────────────────────────

export async function searchMaterials(query: string): Promise<MaterialView[]> {
  return invoke<MaterialView[]>("search_materials", { query });
}

export async function listMaterialSpecs(materialId: string): Promise<MaterialSpec[]> {
  return invoke<MaterialSpec[]>("list_material_specs", { materialId });
}

export async function upsertMaterialSpec(spec: MaterialSpec): Promise<void> {
  return invoke<void>("upsert_material_spec", { spec });
}

export async function deleteMaterialSpec(materialId: string, specKey: string): Promise<void> {
  return invoke<void>("delete_material_spec", { materialId, specKey });
}

export async function listPriceTiers(materialId: string): Promise<PriceTier[]> {
  return invoke<PriceTier[]>("list_price_tiers", { materialId });
}

export async function upsertPriceTier(tier: PriceTier): Promise<number> {
  return invoke<number>("upsert_price_tier", { tier });
}

export async function deletePriceTier(id: number): Promise<void> {
  return invoke<void>("delete_price_tier", { id });
}

export async function listCertifications(materialId: string): Promise<Certification[]> {
  return invoke<Certification[]>("list_certifications", { materialId });
}

export async function upsertCertification(cert: Certification): Promise<number> {
  return invoke<number>("upsert_certification", { cert });
}

export async function deleteCertification(id: number): Promise<void> {
  return invoke<void>("delete_certification", { id });
}

export async function listSubcategories(category: string): Promise<string[]> {
  return invoke<string[]>("list_subcategories", { category });
}
