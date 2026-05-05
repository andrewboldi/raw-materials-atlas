//! Loads the bundled `seed/*.json` files into the SQLite catalog on first launch
//! and on every subsequent launch (idempotently — upserts only). Materials
//! removed from the seed are NOT deleted from the user's DB; this lets the user
//! customize without losing their work across app upgrades.

use std::path::{Path, PathBuf};

use serde::Deserialize;

use crate::db::Db;
use crate::error::{Error, Result};
use crate::models::{
    BomItem, BomTemplate, Category, Certification, IndustryUse, Material, PriceTier,
    RelatedMaterial, SourceType, Supplier, Tag,
};

/// Locate the `seed/` directory regardless of whether we're running from
/// `cargo tauri dev` (CWD = `src-tauri/`) or a packaged binary.
pub fn seed_dir() -> PathBuf {
    let candidates = [
        // dev: cargo tauri dev (CWD = src-tauri/)
        PathBuf::from("../seed"),
        // dev: invoking the binary directly (CWD = repo root)
        PathBuf::from("seed"),
        // bundled resource location relative to the executable
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|p| p.join("seed")))
            .unwrap_or_else(|| PathBuf::from("seed")),
    ];
    for c in candidates {
        if c.is_dir() {
            return c;
        }
    }
    PathBuf::from("seed")
}

#[derive(Debug, Deserialize)]
struct SeedFile {
    materials: Vec<SeedMaterial>,
    #[serde(default)]
    tags: Vec<Tag>,
    #[serde(default)]
    material_tags: Vec<MaterialTagSeed>,
    #[serde(default)]
    suppliers: Vec<SeedSupplier>,
    #[serde(default)]
    industry_uses: Vec<SeedIndustryUse>,
    #[serde(default)]
    related_materials: Vec<SeedRelated>,
    #[serde(default)]
    bom_templates: Vec<SeedBomTemplate>,
    #[serde(default)]
    price_tiers: Vec<SeedPriceTier>,
    #[serde(default)]
    certifications: Vec<SeedCertification>,
}

#[derive(Debug, Deserialize)]
struct MaterialTagSeed {
    material_id: String,
    tags: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct SeedMaterial {
    id: String,
    #[serde(default)]
    parent_id: Option<String>,
    name: String,
    category: String,
    unit: String,
    source_type: String,
    source_config: serde_json::Value,
    #[serde(default)]
    knowledge_path: Option<String>,
    #[serde(default = "default_active")]
    is_active: bool,
    #[serde(default)]
    display_order: i64,
    #[serde(default = "default_multiplier")]
    unit_multiplier: f64,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    subcategory: Option<String>,
    #[serde(default)]
    description: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SeedSupplier {
    material_id: String,
    name: String,
    url: String,
    #[serde(default)]
    min_order_qty: Option<f64>,
    #[serde(default)]
    min_order_unit: Option<String>,
    #[serde(default)]
    min_order_usd: Option<f64>,
    #[serde(default)]
    notes: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SeedIndustryUse {
    material_id: String,
    #[serde(default)]
    company: Option<String>,
    #[serde(default)]
    product: Option<String>,
    #[serde(default)]
    role: Option<String>,
    #[serde(default)]
    reference_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SeedRelated {
    material_id: String,
    related_id: String,
    relation: String,
    #[serde(default)]
    notes: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SeedBomTemplate {
    id: String,
    name: String,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    items: Vec<SeedBomItem>,
}

#[derive(Debug, Deserialize)]
struct SeedBomItem {
    material_id: String,
    qty: f64,
    unit: String,
    #[serde(default)]
    notes: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SeedPriceTier {
    material_id: String,
    min_qty: f64,
    #[serde(default)]
    max_qty: Option<f64>,
    unit: String,
    price_usd: f64,
    #[serde(default)]
    notes: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SeedCertification {
    material_id: String,
    name: String,
    #[serde(default)]
    standard: Option<String>,
    #[serde(default)]
    notes: Option<String>,
}

fn default_active() -> bool {
    true
}
fn default_multiplier() -> f64 {
    1.0
}

pub fn apply_seed(db: &Db, dir: impl AsRef<Path>) -> Result<SeedSummary> {
    let dir = dir.as_ref();
    let path = dir.join("materials.json");
    let bytes = std::fs::read(&path).map_err(|e| {
        Error::Config(format!(
            "failed to read seed file {}: {e}",
            path.display()
        ))
    })?;
    let seed: SeedFile = serde_json::from_slice(&bytes)
        .map_err(|e| Error::Parse(format!("seed parse error in {}: {e}", path.display())))?;
    apply_seed_data(db, &seed)
}

#[derive(Debug, Default, Clone, Copy)]
pub struct SeedSummary {
    pub materials: usize,
    pub tags: usize,
    pub tag_links: usize,
    pub suppliers: usize,
    pub industry_uses: usize,
    pub related: usize,
    pub bom_templates: usize,
}

fn apply_seed_data(db: &Db, seed: &SeedFile) -> Result<SeedSummary> {
    for tag in &seed.tags {
        db.upsert_tag(tag)?;
    }
    let mut tag_links = 0usize;
    for sm in &seed.materials {
        let category = Category::from_str(&sm.category)
            .ok_or_else(|| Error::Config(format!("unknown category {}", sm.category)))?;
        let source_type = SourceType::from_str(&sm.source_type).ok_or_else(|| {
            Error::Config(format!(
                "unknown source_type {} for material {}",
                sm.source_type, sm.id
            ))
        })?;
        let m = Material {
            id: sm.id.clone(),
            parent_id: sm.parent_id.clone(),
            name: sm.name.clone(),
            category,
            unit: sm.unit.clone(),
            source_type,
            source_config: sm.source_config.clone(),
            knowledge_path: sm.knowledge_path.clone(),
            is_active: sm.is_active,
            display_order: sm.display_order,
            unit_multiplier: sm.unit_multiplier,
            image_path: None,
            subcategory: sm.subcategory.clone(),
            description: sm.description.clone(),
        };
        db.upsert_material(&m)?;
        if !sm.tags.is_empty() {
            db.set_material_tags(&sm.id, &sm.tags)?;
            tag_links += sm.tags.len();
        }
    }
    for link in &seed.material_tags {
        db.set_material_tags(&link.material_id, &link.tags)?;
        tag_links += link.tags.len();
    }

    for ss in &seed.suppliers {
        let supplier = Supplier {
            id: 0,
            material_id: ss.material_id.clone(),
            name: ss.name.clone(),
            url: ss.url.clone(),
            min_order_qty: ss.min_order_qty,
            min_order_unit: ss.min_order_unit.clone(),
            min_order_usd: ss.min_order_usd,
            notes: ss.notes.clone(),
            lead_time_days: None,
            lead_time_notes: None,
        };
        db.upsert_supplier(&supplier)?;
    }

    for su in &seed.industry_uses {
        let iu = IndustryUse {
            id: 0,
            material_id: su.material_id.clone(),
            company: su.company.clone(),
            product: su.product.clone(),
            role: su.role.clone(),
            reference_url: su.reference_url.clone(),
        };
        db.upsert_industry_use(&iu)?;
    }

    for sr in &seed.related_materials {
        let rm = RelatedMaterial {
            material_id: sr.material_id.clone(),
            related_id: sr.related_id.clone(),
            relation: sr.relation.clone(),
            notes: sr.notes.clone(),
        };
        db.set_related_materials(&sr.material_id, &[rm])?;
    }

    for sb in &seed.bom_templates {
        let tmpl = BomTemplate {
            id: sb.id.clone(),
            name: sb.name.clone(),
            description: sb.description.clone(),
        };
        if db.get_bom_template(&sb.id)?.is_none() {
            db.create_bom_template(&tmpl)?;
        } else {
            db.update_bom_template(&tmpl)?;
        }
        for si in &sb.items {
            let item = BomItem {
                bom_id: sb.id.clone(),
                material_id: si.material_id.clone(),
                qty: si.qty,
                unit: si.unit.clone(),
                notes: si.notes.clone(),
            };
            db.add_bom_item(&item)?;
        }
    }

    for st in &seed.price_tiers {
        let tier = PriceTier {
            id: 0,
            material_id: st.material_id.clone(),
            supplier_id: None,
            min_qty: st.min_qty,
            max_qty: st.max_qty,
            unit: st.unit.clone(),
            price_usd: st.price_usd,
            notes: st.notes.clone(),
        };
        db.upsert_price_tier(&tier)?;
    }

    for sc in &seed.certifications {
        let cert = Certification {
            id: 0,
            material_id: sc.material_id.clone(),
            name: sc.name.clone(),
            standard: sc.standard.clone(),
            notes: sc.notes.clone(),
        };
        db.upsert_certification(&cert)?;
    }

    Ok(SeedSummary {
        materials: seed.materials.len(),
        tags: seed.tags.len(),
        tag_links,
        suppliers: seed.suppliers.len(),
        industry_uses: seed.industry_uses.len(),
        related: seed.related_materials.len(),
        bom_templates: seed.bom_templates.len(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn tmp_db() -> Db {
        let dir = tempfile::tempdir().unwrap().into_path();
        Db::open(dir.join("atlas.db")).unwrap()
    }

    #[test]
    fn seed_inserts_materials_and_tags() {
        let db = tmp_db();
        let seed = SeedFile {
            materials: vec![SeedMaterial {
                id: "copper".into(),
                parent_id: None,
                name: "Copper".into(),
                category: "metals".into(),
                unit: "lb".into(),
                source_type: "yahoo".into(),
                source_config: json!({"ticker": "HG=F"}),
                knowledge_path: Some("materials/copper.md".into()),
                is_active: true,
                display_order: 1,
                unit_multiplier: 1.0,
                tags: vec!["conductor".into(), "structural".into()],
                subcategory: Some("base-metals".into()),
                description: Some("A ductile metal with excellent conductivity.".into()),
            }],
            tags: vec![
                Tag {
                    id: "conductor".into(),
                    label: "Conductor".into(),
                    color: "#3b82f6".into(),
                },
                Tag {
                    id: "structural".into(),
                    label: "Structural".into(),
                    color: "#a3a3a3".into(),
                },
            ],
            material_tags: vec![],
            suppliers: vec![],
            industry_uses: vec![],
            related_materials: vec![],
            bom_templates: vec![],
            price_tiers: vec![],
            certifications: vec![],
        };
        let s = apply_seed_data(&db, &seed).unwrap();
        assert_eq!(s.materials, 1);
        assert_eq!(s.tags, 2);
        let materials = db.list_active_materials().unwrap();
        assert_eq!(materials.len(), 1);
        let tags = db.tags_for_material("copper").unwrap();
        assert_eq!(tags, vec!["conductor".to_string(), "structural".into()]);
    }

    #[test]
    fn unknown_category_errors() {
        let db = tmp_db();
        let seed = SeedFile {
            materials: vec![SeedMaterial {
                id: "x".into(),
                parent_id: None,
                name: "X".into(),
                category: "bogus".into(),
                unit: "kg".into(),
                source_type: "yahoo".into(),
                source_config: json!({"ticker": "X"}),
                knowledge_path: None,
                is_active: true,
                display_order: 0,
                unit_multiplier: 1.0,
                tags: vec![],
                subcategory: None,
                description: None,
            }],
            tags: vec![],
            material_tags: vec![],
            suppliers: vec![],
            industry_uses: vec![],
            related_materials: vec![],
            bom_templates: vec![],
            price_tiers: vec![],
            certifications: vec![],
        };
        assert!(apply_seed_data(&db, &seed).is_err());
    }
}
