//! Tauri IPC command handlers. Each `#[tauri::command]` is callable from the
//! React frontend via `invoke("cmd_name", { args })`.

use chrono::Utc;
use std::time::Duration;

use crate::db::Db;
use crate::error::{Error, Result};
use crate::fetcher;
use crate::models::{
    BomDetailResponse, BomItem, BomItemView, BomTemplate, Certification, IndustryUse, Material,
    MaterialSpec, MaterialView, PricePoint, PriceTier, RefreshOutcome, RefreshSummary,
    RelatedMaterial, Supplier, Tag,
};
use crate::state::AppState;
use crate::stats;

/// Build a `MaterialView` for every active material: current price, Δ-day,
/// Z-score, tags. Runs entirely from the local DB (no network).
#[tauri::command]
pub async fn list_materials(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<MaterialView>> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || build_views(&db)).await?
}

#[tauri::command]
pub async fn get_material_detail(
    id: String,
    state: tauri::State<'_, AppState>,
) -> Result<MaterialDetailResponse> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let mat = db
            .get_material(&id)?
            .ok_or_else(|| Error::NotFound(format!("material {id}")))?;
        let history = db.price_history(&id)?;
        let suppliers = db.list_suppliers(&id)?;
        let industry_uses = db.list_industry_uses(&id)?;
        let related = db.list_related(&id)?;
        let tags = db.tags_for_material(&id)?;
        let last_refresh = db.last_refresh(&id)?;
        let z = stats::z_score_1y(&history);
        let change_1d = stats::change_pct_1d(&history);

        let specs = db.list_material_specs(&id)?;
        let price_tiers = db.list_price_tiers(&id)?;
        let certifications = db.list_certifications(&id)?;

        let variants = if mat.parent_id.is_none() {
            let all = db.list_active_materials()?;
            all.into_iter()
                .filter(|m| m.parent_id.as_deref() == Some(&id))
                .collect()
        } else {
            vec![]
        };

        Ok(MaterialDetailResponse {
            material: mat,
            history,
            suppliers,
            industry_uses,
            related,
            tags,
            z_score_1y: z,
            change_pct_1d: change_1d,
            variants,
            last_refresh_at: last_refresh.as_ref().map(|r| r.refreshed_at.to_rfc3339()),
            last_refresh_ok: last_refresh.as_ref().map(|r| r.ok).unwrap_or(true),
            last_refresh_error: last_refresh.and_then(|r| r.error),
            specs,
            price_tiers,
            certifications,
        })
    })
    .await?
}

#[tauri::command]
pub async fn list_tags(state: tauri::State<'_, AppState>) -> Result<Vec<Tag>> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.list_tags()).await?
}

/// Refresh prices for all active materials. Acquires a lock so concurrent
/// refreshes are serialized (the button stays disabled while running).
#[tauri::command]
pub async fn refresh_all(state: tauri::State<'_, AppState>) -> Result<RefreshSummary> {
    let _guard = state.refresh_lock.lock().await;
    do_refresh(&state.db, &state.http).await
}

/// Refresh a single material by id.
#[tauri::command]
pub async fn refresh_one(
    id: String,
    state: tauri::State<'_, AppState>,
) -> Result<RefreshOutcome> {
    let mat = {
        let db = state.db.clone();
        let id_clone = id.clone();
        tokio::task::spawn_blocking(move || db.get_material(&id_clone)).await??
    }
    .ok_or_else(|| Error::NotFound(format!("material {id}")))?;

    refresh_material(&mat, &state.db, &state.http).await
}

#[tauri::command]
pub async fn get_price_history(
    id: String,
    max_days: Option<usize>,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<PricePoint>> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        if let Some(n) = max_days {
            db.price_history_recent(&id, n)
        } else {
            db.price_history(&id)
        }
    })
    .await?
}

#[tauri::command]
pub async fn get_last_refresh_time(
    state: tauri::State<'_, AppState>,
) -> Result<Option<String>> {
    let ts = state.last_full_refresh.read().map(|t| t.to_rfc3339());
    Ok(ts)
}

// ── Internal helpers ────────────────────────────────────────────────────────

fn build_views(db: &Db) -> Result<Vec<MaterialView>> {
    let materials = db.list_active_materials()?;
    let mut views = Vec::with_capacity(materials.len());
    for mat in materials {
        let history = db.price_history_recent(&mat.id, stats::ONE_YEAR_DAYS)?;
        let last_refresh = db.last_refresh(&mat.id)?;
        let tags = db.tags_for_material(&mat.id)?;
        let current = history.last().map(|p| p.price_usd);
        let current_date = history.last().map(|p| p.observed_at);
        let z = stats::z_score_1y(&history);
        let change = stats::change_pct_1d(&history);
        views.push(MaterialView {
            material: mat,
            current_price: current,
            current_observed_at: current_date,
            change_pct_1d: change,
            z_score_1y: z,
            history_points: history.len(),
            last_refresh_at: last_refresh.as_ref().map(|r| r.refreshed_at),
            last_refresh_ok: last_refresh.as_ref().map(|r| r.ok).unwrap_or(true),
            last_refresh_error: last_refresh.and_then(|r| r.error),
            tags,
        });
    }
    Ok(views)
}

pub async fn do_refresh(db: &Db, http: &reqwest::Client) -> Result<RefreshSummary> {
    let started = Utc::now();
    let materials = {
        let db = db.clone();
        tokio::task::spawn_blocking(move || db.list_active_materials()).await??
    };
    let mut outcomes = Vec::with_capacity(materials.len());
    for mat in &materials {
        let outcome = refresh_material(mat, db, http).await;
        match outcome {
            Ok(o) => outcomes.push(o),
            Err(e) => outcomes.push(RefreshOutcome {
                material_id: mat.id.clone(),
                ok: false,
                price: None,
                error: Some(e.to_string()),
                history_inserted: 0,
            }),
        }
        // Polite delay between requests to avoid rate limiting
        tokio::time::sleep(Duration::from_millis(300)).await;
    }
    let finished = Utc::now();
    let ok = outcomes.iter().filter(|o| o.ok).count();
    let failed = outcomes.iter().filter(|o| !o.ok).count();
    Ok(RefreshSummary {
        started_at: started,
        finished_at: finished,
        total: outcomes.len(),
        ok,
        failed,
        outcomes,
    })
}

async fn refresh_material(
    mat: &Material,
    db: &Db,
    http: &reqwest::Client,
) -> Result<RefreshOutcome> {
    let fetched = fetcher::fetch_for(mat, http).await;
    let now = Utc::now();

    match fetched {
        Ok(series) => {
            let series = series.ensure_usd()?;
            let multiplier = if mat.unit_multiplier != 0.0 {
                mat.unit_multiplier
            } else {
                1.0
            };
            let points: Vec<PricePoint> = series
                .history
                .iter()
                .map(|(date, price)| PricePoint {
                    material_id: mat.id.clone(),
                    observed_at: *date,
                    price_usd: price * multiplier,
                    source: series.source_label.clone(),
                })
                .collect();
            let current = series.current_price * multiplier;
            let db_prices = db.clone();
            let mat_id = mat.id.clone();
            let inserted = tokio::task::spawn_blocking(move || {
                db_prices.upsert_prices(&mat_id, &points)
            })
            .await??;

            let outcome = RefreshOutcome {
                material_id: mat.id.clone(),
                ok: true,
                price: Some(current),
                error: None,
                history_inserted: inserted,
            };
            let db_log = db.clone();
            let o2 = outcome.clone();
            tokio::task::spawn_blocking(move || db_log.record_refresh(&o2, now)).await??;
            Ok(outcome)
        }
        Err(e) => {
            let outcome = RefreshOutcome {
                material_id: mat.id.clone(),
                ok: false,
                price: None,
                error: Some(e.to_string()),
                history_inserted: 0,
            };
            let db_log = db.clone();
            let o2 = outcome.clone();
            tokio::task::spawn_blocking(move || db_log.record_refresh(&o2, now)).await??;
            Ok(outcome)
        }
    }
}

#[tauri::command]
pub async fn read_knowledge_sheet(
    path: String,
    app: tauri::AppHandle,
) -> Result<String> {
    use tauri::Manager;
    let resource_dir = app
        .path()
        .resource_dir()
        .map_err(|e| Error::Io(std::io::Error::new(std::io::ErrorKind::NotFound, e.to_string())))?;
    let file_path = resource_dir.join(&path);
    if !file_path.exists() {
        let dev_candidates = [
            std::path::PathBuf::from("..").join(&path),
            std::path::PathBuf::from(&path),
        ];
        for candidate in &dev_candidates {
            if candidate.exists() {
                let content = tokio::fs::read_to_string(candidate).await?;
                return Ok(content);
            }
        }
        return Err(Error::NotFound(format!("knowledge sheet: {path}")));
    }
    let content = tokio::fs::read_to_string(&file_path).await?;
    Ok(content)
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct MaterialDetailResponse {
    pub material: Material,
    pub history: Vec<PricePoint>,
    pub suppliers: Vec<Supplier>,
    pub industry_uses: Vec<IndustryUse>,
    pub related: Vec<RelatedMaterial>,
    pub tags: Vec<String>,
    pub z_score_1y: Option<f64>,
    pub change_pct_1d: Option<f64>,
    pub variants: Vec<Material>,
    pub last_refresh_at: Option<String>,
    pub last_refresh_ok: bool,
    pub last_refresh_error: Option<String>,
    pub specs: Vec<MaterialSpec>,
    pub price_tiers: Vec<PriceTier>,
    pub certifications: Vec<Certification>,
}

// ── Catalog CRUD commands ─────────────────────────────────────────────

#[tauri::command]
pub async fn list_all_materials(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<Material>> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.list_all_materials()).await?
}

#[tauri::command]
pub async fn upsert_material_cmd(
    material: Material,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.upsert_material(&material)).await?
}

#[tauri::command]
pub async fn delete_material_cmd(
    id: String,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.delete_material(&id)).await?
}

#[tauri::command]
pub async fn upsert_supplier_cmd(
    supplier: Supplier,
    state: tauri::State<'_, AppState>,
) -> Result<i64> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.upsert_supplier(&supplier)).await?
}

#[tauri::command]
pub async fn delete_supplier_cmd(
    id: i64,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.delete_supplier(id)).await?
}

#[tauri::command]
pub async fn upsert_industry_use_cmd(
    use_entry: IndustryUse,
    state: tauri::State<'_, AppState>,
) -> Result<i64> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.upsert_industry_use(&use_entry)).await?
}

#[tauri::command]
pub async fn delete_industry_use_cmd(
    id: i64,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.delete_industry_use(id)).await?
}

#[tauri::command]
pub async fn set_related_materials_cmd(
    material_id: String,
    related: Vec<RelatedMaterial>,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.set_related_materials(&material_id, &related)).await?
}

#[tauri::command]
pub async fn upsert_tag_cmd(
    tag: Tag,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.upsert_tag(&tag)).await?
}

#[tauri::command]
pub async fn set_material_tags_cmd(
    material_id: String,
    tag_ids: Vec<String>,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.set_material_tags(&material_id, &tag_ids)).await?
}

// ── BOM commands ──────────────────────────────────────────────────────

#[tauri::command]
pub async fn list_bom_templates(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<BomTemplate>> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.list_bom_templates()).await?
}

#[tauri::command]
pub async fn get_bom_detail(
    id: String,
    state: tauri::State<'_, AppState>,
) -> Result<BomDetailResponse> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let template = db
            .get_bom_template(&id)?
            .ok_or_else(|| Error::NotFound(format!("bom template {id}")))?;
        let items: Vec<BomItemView> = db.list_bom_item_views(&id)?;
        let grand_total: f64 = items.iter().filter_map(|i| i.line_total).sum();
        let as_of = Utc::now().format("%Y-%m-%d").to_string();
        Ok(BomDetailResponse {
            template,
            items,
            grand_total,
            as_of,
        })
    })
    .await?
}

#[tauri::command]
pub async fn create_bom_template(
    template: BomTemplate,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.create_bom_template(&template)).await?
}

#[tauri::command]
pub async fn clone_bom_template(
    source_id: String,
    new_id: String,
    new_name: String,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.clone_bom_template(&source_id, &new_id, &new_name))
        .await?
}

#[tauri::command]
pub async fn update_bom_template(
    template: BomTemplate,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.update_bom_template(&template)).await?
}

#[tauri::command]
pub async fn delete_bom_template(
    id: String,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.delete_bom_template(&id)).await?
}

#[tauri::command]
pub async fn add_bom_item(
    item: BomItem,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.add_bom_item(&item)).await?
}

#[tauri::command]
pub async fn update_bom_item(
    item: BomItem,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.update_bom_item(&item)).await?
}

#[tauri::command]
pub async fn remove_bom_item(
    bom_id: String,
    material_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.remove_bom_item(&bom_id, &material_id)).await?
}

// ── V2 commands ──────────────────────────────────────────────────────

#[tauri::command]
pub async fn search_materials(
    query: String,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<MaterialView>> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let ids = db.search_materials(&query)?;
        let all_views = build_views(&db)?;
        Ok(all_views.into_iter().filter(|v| ids.contains(&v.material.id)).collect())
    })
    .await?
}

#[tauri::command]
pub async fn list_material_specs(
    id: String,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<MaterialSpec>> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.list_material_specs(&id)).await?
}

#[tauri::command]
pub async fn upsert_material_spec(
    spec: MaterialSpec,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.upsert_material_spec(&spec)).await?
}

#[tauri::command]
pub async fn delete_material_spec(
    material_id: String,
    spec_key: String,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.delete_material_spec(&material_id, &spec_key)).await?
}

#[tauri::command]
pub async fn list_price_tiers(
    material_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<PriceTier>> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.list_price_tiers(&material_id)).await?
}

#[tauri::command]
pub async fn upsert_price_tier(
    tier: PriceTier,
    state: tauri::State<'_, AppState>,
) -> Result<i64> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.upsert_price_tier(&tier)).await?
}

#[tauri::command]
pub async fn delete_price_tier(
    id: i64,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.delete_price_tier(id)).await?
}

#[tauri::command]
pub async fn list_certifications(
    material_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<Certification>> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.list_certifications(&material_id)).await?
}

#[tauri::command]
pub async fn upsert_certification(
    cert: Certification,
    state: tauri::State<'_, AppState>,
) -> Result<i64> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.upsert_certification(&cert)).await?
}

#[tauri::command]
pub async fn delete_certification(
    id: i64,
    state: tauri::State<'_, AppState>,
) -> Result<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.delete_certification(id)).await?
}

#[tauri::command]
pub async fn list_subcategories(
    category: String,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<String>> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.list_subcategories(&category)).await?
}
