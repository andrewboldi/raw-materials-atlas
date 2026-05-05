//! SQLite layer. Owns the connection, runs migrations on startup, and exposes
//! typed query helpers consumed by `commands.rs`, `seed.rs`, and the scheduler.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use chrono::{DateTime, NaiveDate, Utc};
use parking_lot::Mutex;
use rusqlite::{params, Connection, OptionalExtension, Row};
use rusqlite_migration::{Migrations, M};

use crate::error::Result;
use crate::models::{
    BomItem, BomItemView, BomTemplate, Category, Certification, IndustryUse, Material,
    MaterialSpec, PricePoint, PriceTier, RelatedMaterial, RefreshOutcome, SourceType, Supplier, Tag,
};

/// Thread-safe handle to the SQLite database. Cloning is cheap (Arc).
#[derive(Clone)]
pub struct Db {
    inner: Arc<Mutex<Connection>>,
    path: PathBuf,
}

impl Db {
    /// Open (or create) the database at `path`, run pending migrations, and
    /// configure pragmas for a desktop-app workload.
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let path = path.as_ref().to_path_buf();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut conn = Connection::open(&path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.pragma_update(None, "temp_store", "MEMORY")?;
        Self::migrations().to_latest(&mut conn)?;
        Ok(Self {
            inner: Arc::new(Mutex::new(conn)),
            path,
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    fn migrations() -> Migrations<'static> {
        Migrations::new(vec![M::up(SCHEMA_V1), M::up(SCHEMA_V2)])
    }

    /// Borrow the underlying connection for a synchronous closure. The lock is
    /// held for the duration of the closure, so callers should keep work brief.
    pub fn with_conn<R>(&self, f: impl FnOnce(&Connection) -> Result<R>) -> Result<R> {
        let guard = self.inner.lock();
        f(&guard)
    }

    pub fn with_conn_mut<R>(&self, f: impl FnOnce(&mut Connection) -> Result<R>) -> Result<R> {
        let mut guard = self.inner.lock();
        f(&mut guard)
    }

    pub fn list_active_materials(&self) -> Result<Vec<Material>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT id, parent_id, name, category, unit, source_type, source_config,
                        knowledge_path, is_active, display_order, unit_multiplier,
                        image_path, subcategory, description
                 FROM materials WHERE is_active = 1
                 ORDER BY category, display_order, name",
            )?;
            let rows = stmt
                .query_map([], material_from_row)?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn list_all_materials(&self) -> Result<Vec<Material>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT id, parent_id, name, category, unit, source_type, source_config,
                        knowledge_path, is_active, display_order, unit_multiplier,
                        image_path, subcategory, description
                 FROM materials
                 ORDER BY category, display_order, name",
            )?;
            let rows = stmt
                .query_map([], material_from_row)?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn get_material(&self, id: &str) -> Result<Option<Material>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT id, parent_id, name, category, unit, source_type, source_config,
                        knowledge_path, is_active, display_order, unit_multiplier,
                        image_path, subcategory, description
                 FROM materials WHERE id = ?1",
            )?;
            let row = stmt
                .query_row([id], material_from_row)
                .optional()?;
            Ok(row)
        })
    }

    pub fn upsert_material(&self, m: &Material) -> Result<()> {
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO materials (id, parent_id, name, category, unit, source_type,
                    source_config, knowledge_path, is_active, display_order, unit_multiplier,
                    image_path, subcategory, description)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
                 ON CONFLICT(id) DO UPDATE SET
                    parent_id = excluded.parent_id,
                    name = excluded.name,
                    category = excluded.category,
                    unit = excluded.unit,
                    source_type = excluded.source_type,
                    source_config = excluded.source_config,
                    knowledge_path = excluded.knowledge_path,
                    is_active = excluded.is_active,
                    display_order = excluded.display_order,
                    unit_multiplier = excluded.unit_multiplier,
                    image_path = excluded.image_path,
                    subcategory = excluded.subcategory,
                    description = excluded.description",
                params![
                    m.id,
                    m.parent_id,
                    m.name,
                    m.category.as_str(),
                    m.unit,
                    m.source_type.as_str(),
                    m.source_config.to_string(),
                    m.knowledge_path,
                    m.is_active as i64,
                    m.display_order,
                    m.unit_multiplier,
                    m.image_path,
                    m.subcategory,
                    m.description,
                ],
            )?;
            Ok(())
        })
    }

    pub fn delete_material(&self, id: &str) -> Result<()> {
        self.with_conn(|c| {
            c.execute("DELETE FROM materials WHERE id = ?1", params![id])?;
            Ok(())
        })
    }

    /// Replace stored prices for `material_id` covering each `observed_at` in
    /// `points`. Used after every fetch so the daily series stays canonical.
    pub fn upsert_prices(&self, material_id: &str, points: &[PricePoint]) -> Result<usize> {
        if points.is_empty() {
            return Ok(0);
        }
        self.with_conn_mut(|c| {
            let tx = c.transaction()?;
            let mut inserted = 0usize;
            {
                let mut stmt = tx.prepare(
                    "INSERT INTO prices (material_id, observed_at, price_usd, source)
                     VALUES (?1, ?2, ?3, ?4)
                     ON CONFLICT(material_id, observed_at) DO UPDATE SET
                        price_usd = excluded.price_usd,
                        source = excluded.source",
                )?;
                for p in points {
                    debug_assert_eq!(p.material_id, material_id);
                    stmt.execute(params![
                        material_id,
                        p.observed_at.format("%Y-%m-%d").to_string(),
                        p.price_usd,
                        p.source,
                    ])?;
                    inserted += 1;
                }
            }
            tx.commit()?;
            Ok(inserted)
        })
    }

    /// Return all stored prices for `material_id` in ascending date order.
    pub fn price_history(&self, material_id: &str) -> Result<Vec<PricePoint>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT material_id, observed_at, price_usd, source
                 FROM prices WHERE material_id = ?1 ORDER BY observed_at ASC",
            )?;
            let rows = stmt
                .query_map([material_id], price_from_row)?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    /// Limited tail of price history (most recent N), in ascending date order.
    pub fn price_history_recent(
        &self,
        material_id: &str,
        max_days: usize,
    ) -> Result<Vec<PricePoint>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT material_id, observed_at, price_usd, source FROM (
                     SELECT material_id, observed_at, price_usd, source
                     FROM prices WHERE material_id = ?1
                     ORDER BY observed_at DESC LIMIT ?2
                 ) ORDER BY observed_at ASC",
            )?;
            let rows = stmt
                .query_map(params![material_id, max_days as i64], price_from_row)?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn record_refresh(
        &self,
        outcome: &RefreshOutcome,
        at: DateTime<Utc>,
    ) -> Result<()> {
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO refresh_log (material_id, refreshed_at, ok, price_usd,
                    history_inserted, error)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    outcome.material_id,
                    at.to_rfc3339(),
                    outcome.ok as i64,
                    outcome.price,
                    outcome.history_inserted as i64,
                    outcome.error,
                ],
            )?;
            Ok(())
        })
    }

    pub fn last_refresh(&self, material_id: &str) -> Result<Option<RefreshLogEntry>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT material_id, refreshed_at, ok, price_usd, history_inserted, error
                 FROM refresh_log WHERE material_id = ?1
                 ORDER BY refreshed_at DESC LIMIT 1",
            )?;
            let row = stmt
                .query_row([material_id], refresh_from_row)
                .optional()?;
            Ok(row)
        })
    }

    pub fn list_tags(&self) -> Result<Vec<Tag>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare("SELECT id, label, color FROM tags ORDER BY label")?;
            let rows = stmt
                .query_map([], |r| {
                    Ok(Tag {
                        id: r.get(0)?,
                        label: r.get(1)?,
                        color: r.get(2)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn upsert_tag(&self, tag: &Tag) -> Result<()> {
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO tags (id, label, color) VALUES (?1, ?2, ?3)
                 ON CONFLICT(id) DO UPDATE SET label = excluded.label, color = excluded.color",
                params![tag.id, tag.label, tag.color],
            )?;
            Ok(())
        })
    }

    pub fn set_material_tags(&self, material_id: &str, tag_ids: &[String]) -> Result<()> {
        self.with_conn_mut(|c| {
            let tx = c.transaction()?;
            tx.execute(
                "DELETE FROM material_tags WHERE material_id = ?1",
                params![material_id],
            )?;
            {
                let mut stmt = tx.prepare(
                    "INSERT INTO material_tags (material_id, tag_id) VALUES (?1, ?2)",
                )?;
                for tid in tag_ids {
                    stmt.execute(params![material_id, tid])?;
                }
            }
            tx.commit()?;
            Ok(())
        })
    }

    pub fn tags_for_material(&self, material_id: &str) -> Result<Vec<String>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT tag_id FROM material_tags WHERE material_id = ?1 ORDER BY tag_id",
            )?;
            let rows = stmt
                .query_map([material_id], |r| r.get::<_, String>(0))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn upsert_supplier(&self, s: &Supplier) -> Result<i64> {
        self.with_conn(|c| {
            if s.id > 0 {
                c.execute(
                    "UPDATE suppliers SET material_id=?1, name=?2, url=?3, min_order_qty=?4,
                        min_order_unit=?5, min_order_usd=?6, notes=?7,
                        lead_time_days=?8, lead_time_notes=?9 WHERE id=?10",
                    params![
                        s.material_id, s.name, s.url, s.min_order_qty, s.min_order_unit,
                        s.min_order_usd, s.notes, s.lead_time_days, s.lead_time_notes, s.id
                    ],
                )?;
                Ok(s.id)
            } else {
                let existing: Option<i64> = c
                    .query_row(
                        "SELECT id FROM suppliers WHERE material_id=?1 AND name=?2 AND url=?3",
                        params![s.material_id, s.name, s.url],
                        |r| r.get(0),
                    )
                    .optional()?;
                if let Some(id) = existing {
                    c.execute(
                        "UPDATE suppliers SET min_order_qty=?1, min_order_unit=?2,
                            min_order_usd=?3, notes=?4, lead_time_days=?5,
                            lead_time_notes=?6 WHERE id=?7",
                        params![
                            s.min_order_qty, s.min_order_unit, s.min_order_usd,
                            s.notes, s.lead_time_days, s.lead_time_notes, id
                        ],
                    )?;
                    Ok(id)
                } else {
                    c.execute(
                        "INSERT INTO suppliers (material_id, name, url, min_order_qty,
                            min_order_unit, min_order_usd, notes, lead_time_days, lead_time_notes)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                        params![
                            s.material_id, s.name, s.url, s.min_order_qty, s.min_order_unit,
                            s.min_order_usd, s.notes, s.lead_time_days, s.lead_time_notes
                        ],
                    )?;
                    Ok(c.last_insert_rowid())
                }
            }
        })
    }

    pub fn list_suppliers(&self, material_id: &str) -> Result<Vec<Supplier>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT id, material_id, name, url, min_order_qty, min_order_unit,
                        min_order_usd, notes, lead_time_days, lead_time_notes
                 FROM suppliers WHERE material_id = ?1
                 ORDER BY COALESCE(min_order_usd, 1e12), name",
            )?;
            let rows = stmt
                .query_map([material_id], |r| {
                    Ok(Supplier {
                        id: r.get(0)?,
                        material_id: r.get(1)?,
                        name: r.get(2)?,
                        url: r.get(3)?,
                        min_order_qty: r.get(4)?,
                        min_order_unit: r.get(5)?,
                        min_order_usd: r.get(6)?,
                        notes: r.get(7)?,
                        lead_time_days: r.get(8)?,
                        lead_time_notes: r.get(9)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn list_industry_uses(&self, material_id: &str) -> Result<Vec<IndustryUse>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT id, material_id, company, product, role, reference_url
                 FROM industry_uses WHERE material_id = ?1
                 ORDER BY COALESCE(company, ''), COALESCE(product, '')",
            )?;
            let rows = stmt
                .query_map([material_id], |r| {
                    Ok(IndustryUse {
                        id: r.get(0)?,
                        material_id: r.get(1)?,
                        company: r.get(2)?,
                        product: r.get(3)?,
                        role: r.get(4)?,
                        reference_url: r.get(5)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn list_related(&self, material_id: &str) -> Result<Vec<RelatedMaterial>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT material_id, related_id, relation, notes
                 FROM related_materials WHERE material_id = ?1 ORDER BY relation, related_id",
            )?;
            let rows = stmt
                .query_map([material_id], |r| {
                    Ok(RelatedMaterial {
                        material_id: r.get(0)?,
                        related_id: r.get(1)?,
                        relation: r.get(2)?,
                        notes: r.get(3)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn delete_supplier(&self, id: i64) -> Result<()> {
        self.with_conn(|c| {
            c.execute("DELETE FROM suppliers WHERE id = ?1", params![id])?;
            Ok(())
        })
    }

    pub fn upsert_industry_use(&self, u: &IndustryUse) -> Result<i64> {
        self.with_conn(|c| {
            if u.id > 0 {
                c.execute(
                    "UPDATE industry_uses SET material_id=?1, company=?2, product=?3,
                        role=?4, reference_url=?5 WHERE id=?6",
                    params![u.material_id, u.company, u.product, u.role, u.reference_url, u.id],
                )?;
                Ok(u.id)
            } else {
                let existing: Option<i64> = c
                    .query_row(
                        "SELECT id FROM industry_uses WHERE material_id=?1 AND company IS ?2 AND product IS ?3",
                        params![u.material_id, u.company, u.product],
                        |r| r.get(0),
                    )
                    .optional()?;
                if let Some(id) = existing {
                    c.execute(
                        "UPDATE industry_uses SET role=?1, reference_url=?2 WHERE id=?3",
                        params![u.role, u.reference_url, id],
                    )?;
                    Ok(id)
                } else {
                    c.execute(
                        "INSERT INTO industry_uses (material_id, company, product, role, reference_url)
                         VALUES (?1, ?2, ?3, ?4, ?5)",
                        params![u.material_id, u.company, u.product, u.role, u.reference_url],
                    )?;
                    Ok(c.last_insert_rowid())
                }
            }
        })
    }

    pub fn delete_industry_use(&self, id: i64) -> Result<()> {
        self.with_conn(|c| {
            c.execute("DELETE FROM industry_uses WHERE id = ?1", params![id])?;
            Ok(())
        })
    }

    pub fn set_related_materials(
        &self,
        material_id: &str,
        related: &[RelatedMaterial],
    ) -> Result<()> {
        self.with_conn_mut(|c| {
            let tx = c.transaction()?;
            tx.execute(
                "DELETE FROM related_materials WHERE material_id = ?1",
                params![material_id],
            )?;
            {
                let mut stmt = tx.prepare(
                    "INSERT OR IGNORE INTO related_materials (material_id, related_id, relation, notes)
                     VALUES (?1, ?2, ?3, ?4)",
                )?;
                for r in related {
                    stmt.execute(params![material_id, r.related_id, r.relation, r.notes])?;
                }
            }
            tx.commit()?;
            Ok(())
        })
    }

    // ── BOM methods ──────────────────────────────────────────────────────

    pub fn list_bom_templates(&self) -> Result<Vec<BomTemplate>> {
        self.with_conn(|c| {
            let mut stmt =
                c.prepare("SELECT id, name, description FROM bom_templates ORDER BY name")?;
            let rows = stmt
                .query_map([], |r| {
                    Ok(BomTemplate {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        description: r.get(2)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn get_bom_template(&self, id: &str) -> Result<Option<BomTemplate>> {
        self.with_conn(|c| {
            let mut stmt =
                c.prepare("SELECT id, name, description FROM bom_templates WHERE id = ?1")?;
            let row = stmt
                .query_row([id], |r| {
                    Ok(BomTemplate {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        description: r.get(2)?,
                    })
                })
                .optional()?;
            Ok(row)
        })
    }

    pub fn create_bom_template(&self, t: &BomTemplate) -> Result<()> {
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO bom_templates (id, name, description) VALUES (?1, ?2, ?3)",
                params![t.id, t.name, t.description],
            )?;
            Ok(())
        })
    }

    pub fn update_bom_template(&self, t: &BomTemplate) -> Result<()> {
        self.with_conn(|c| {
            c.execute(
                "UPDATE bom_templates SET name = ?2, description = ?3 WHERE id = ?1",
                params![t.id, t.name, t.description],
            )?;
            Ok(())
        })
    }

    pub fn delete_bom_template(&self, id: &str) -> Result<()> {
        self.with_conn(|c| {
            c.execute("DELETE FROM bom_templates WHERE id = ?1", params![id])?;
            Ok(())
        })
    }

    pub fn list_bom_items(&self, bom_id: &str) -> Result<Vec<BomItem>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT bom_id, material_id, qty, unit, notes
                 FROM bom_items WHERE bom_id = ?1
                 ORDER BY material_id",
            )?;
            let rows = stmt
                .query_map([bom_id], |r| {
                    Ok(BomItem {
                        bom_id: r.get(0)?,
                        material_id: r.get(1)?,
                        qty: r.get(2)?,
                        unit: r.get(3)?,
                        notes: r.get(4)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn list_bom_item_views(&self, bom_id: &str) -> Result<Vec<BomItemView>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT bi.bom_id, bi.material_id, m.name, bi.qty, bi.unit, bi.notes,
                        (SELECT p.price_usd FROM prices p
                         WHERE p.material_id = bi.material_id
                         ORDER BY p.observed_at DESC LIMIT 1) AS current_price
                 FROM bom_items bi
                 JOIN materials m ON m.id = bi.material_id
                 WHERE bi.bom_id = ?1
                 ORDER BY m.name",
            )?;
            let rows = stmt
                .query_map([bom_id], |r| {
                    let price: Option<f64> = r.get(6)?;
                    let qty: f64 = r.get(3)?;
                    let line_total = price.map(|p| p * qty);
                    Ok(BomItemView {
                        bom_id: r.get(0)?,
                        material_id: r.get(1)?,
                        material_name: r.get(2)?,
                        qty,
                        unit: r.get(4)?,
                        notes: r.get(5)?,
                        current_price: price,
                        line_total,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn add_bom_item(&self, item: &BomItem) -> Result<()> {
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO bom_items (bom_id, material_id, qty, unit, notes)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(bom_id, material_id) DO UPDATE SET
                    qty = excluded.qty, unit = excluded.unit, notes = excluded.notes",
                params![item.bom_id, item.material_id, item.qty, item.unit, item.notes],
            )?;
            Ok(())
        })
    }

    pub fn update_bom_item(&self, item: &BomItem) -> Result<()> {
        self.with_conn(|c| {
            c.execute(
                "UPDATE bom_items SET qty = ?3, unit = ?4, notes = ?5
                 WHERE bom_id = ?1 AND material_id = ?2",
                params![item.bom_id, item.material_id, item.qty, item.unit, item.notes],
            )?;
            Ok(())
        })
    }

    pub fn remove_bom_item(&self, bom_id: &str, material_id: &str) -> Result<()> {
        self.with_conn(|c| {
            c.execute(
                "DELETE FROM bom_items WHERE bom_id = ?1 AND material_id = ?2",
                params![bom_id, material_id],
            )?;
            Ok(())
        })
    }

    pub fn clone_bom_template(&self, source_id: &str, new_id: &str, new_name: &str) -> Result<()> {
        self.with_conn_mut(|c| {
            let tx = c.transaction()?;
            tx.execute(
                "INSERT INTO bom_templates (id, name, description)
                 SELECT ?2, ?3, description FROM bom_templates WHERE id = ?1",
                params![source_id, new_id, new_name],
            )?;
            tx.execute(
                "INSERT INTO bom_items (bom_id, material_id, qty, unit, notes)
                 SELECT ?2, material_id, qty, unit, notes FROM bom_items WHERE bom_id = ?1",
                params![source_id, new_id],
            )?;
            tx.commit()?;
            Ok(())
        })
    }

    // ── MaterialSpec methods ─────────────────────────────────────────────

    pub fn list_material_specs(&self, material_id: &str) -> Result<Vec<MaterialSpec>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT material_id, spec_key, spec_value, spec_unit, sort_order
                 FROM material_specs WHERE material_id = ?1
                 ORDER BY sort_order, spec_key",
            )?;
            let rows = stmt
                .query_map([material_id], |r| {
                    Ok(MaterialSpec {
                        material_id: r.get(0)?,
                        spec_key: r.get(1)?,
                        spec_value: r.get(2)?,
                        spec_unit: r.get(3)?,
                        sort_order: r.get(4)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn upsert_material_spec(&self, spec: &MaterialSpec) -> Result<()> {
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO material_specs (material_id, spec_key, spec_value, spec_unit, sort_order)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(material_id, spec_key) DO UPDATE SET
                    spec_value = excluded.spec_value,
                    spec_unit = excluded.spec_unit,
                    sort_order = excluded.sort_order",
                params![spec.material_id, spec.spec_key, spec.spec_value, spec.spec_unit, spec.sort_order],
            )?;
            Ok(())
        })
    }

    pub fn delete_material_spec(&self, material_id: &str, spec_key: &str) -> Result<()> {
        self.with_conn(|c| {
            c.execute(
                "DELETE FROM material_specs WHERE material_id = ?1 AND spec_key = ?2",
                params![material_id, spec_key],
            )?;
            Ok(())
        })
    }

    // ── PriceTier methods ────────────────────────────────────────────────

    pub fn list_price_tiers(&self, material_id: &str) -> Result<Vec<PriceTier>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT id, material_id, supplier_id, min_qty, max_qty, unit, price_usd, notes
                 FROM price_tiers WHERE material_id = ?1
                 ORDER BY min_qty",
            )?;
            let rows = stmt
                .query_map([material_id], |r| {
                    Ok(PriceTier {
                        id: r.get(0)?,
                        material_id: r.get(1)?,
                        supplier_id: r.get(2)?,
                        min_qty: r.get(3)?,
                        max_qty: r.get(4)?,
                        unit: r.get(5)?,
                        price_usd: r.get(6)?,
                        notes: r.get(7)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn upsert_price_tier(&self, tier: &PriceTier) -> Result<i64> {
        self.with_conn(|c| {
            if tier.id > 0 {
                c.execute(
                    "UPDATE price_tiers SET material_id=?1, supplier_id=?2, min_qty=?3,
                        max_qty=?4, unit=?5, price_usd=?6, notes=?7 WHERE id=?8",
                    params![
                        tier.material_id, tier.supplier_id, tier.min_qty, tier.max_qty,
                        tier.unit, tier.price_usd, tier.notes, tier.id
                    ],
                )?;
                Ok(tier.id)
            } else {
                let existing: Option<i64> = c
                    .query_row(
                        "SELECT id FROM price_tiers WHERE material_id=?1 AND min_qty=?2 AND unit=?3",
                        params![tier.material_id, tier.min_qty, tier.unit],
                        |r| r.get(0),
                    )
                    .optional()?;
                if let Some(id) = existing {
                    c.execute(
                        "UPDATE price_tiers SET supplier_id=?1, max_qty=?2, price_usd=?3, notes=?4 WHERE id=?5",
                        params![tier.supplier_id, tier.max_qty, tier.price_usd, tier.notes, id],
                    )?;
                    Ok(id)
                } else {
                    c.execute(
                        "INSERT INTO price_tiers (material_id, supplier_id, min_qty, max_qty, unit, price_usd, notes)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                        params![
                            tier.material_id, tier.supplier_id, tier.min_qty, tier.max_qty,
                            tier.unit, tier.price_usd, tier.notes
                        ],
                    )?;
                    Ok(c.last_insert_rowid())
                }
            }
        })
    }

    pub fn delete_price_tier(&self, id: i64) -> Result<()> {
        self.with_conn(|c| {
            c.execute("DELETE FROM price_tiers WHERE id = ?1", params![id])?;
            Ok(())
        })
    }

    // ── Certification methods ────────────────────────────────────────────

    pub fn list_certifications(&self, material_id: &str) -> Result<Vec<Certification>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT id, material_id, name, standard, notes
                 FROM certifications WHERE material_id = ?1
                 ORDER BY name",
            )?;
            let rows = stmt
                .query_map([material_id], |r| {
                    Ok(Certification {
                        id: r.get(0)?,
                        material_id: r.get(1)?,
                        name: r.get(2)?,
                        standard: r.get(3)?,
                        notes: r.get(4)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn upsert_certification(&self, cert: &Certification) -> Result<i64> {
        self.with_conn(|c| {
            if cert.id > 0 {
                c.execute(
                    "UPDATE certifications SET material_id=?1, name=?2, standard=?3, notes=?4
                     WHERE id=?5",
                    params![cert.material_id, cert.name, cert.standard, cert.notes, cert.id],
                )?;
                Ok(cert.id)
            } else {
                let existing: Option<i64> = c
                    .query_row(
                        "SELECT id FROM certifications WHERE material_id=?1 AND name=?2",
                        params![cert.material_id, cert.name],
                        |r| r.get(0),
                    )
                    .optional()?;
                if let Some(id) = existing {
                    c.execute(
                        "UPDATE certifications SET standard=?1, notes=?2 WHERE id=?3",
                        params![cert.standard, cert.notes, id],
                    )?;
                    Ok(id)
                } else {
                    c.execute(
                        "INSERT INTO certifications (material_id, name, standard, notes)
                         VALUES (?1, ?2, ?3, ?4)",
                        params![cert.material_id, cert.name, cert.standard, cert.notes],
                    )?;
                    Ok(c.last_insert_rowid())
                }
            }
        })
    }

    pub fn delete_certification(&self, id: i64) -> Result<()> {
        self.with_conn(|c| {
            c.execute("DELETE FROM certifications WHERE id = ?1", params![id])?;
            Ok(())
        })
    }

    // ── Subcategories ────────────────────────────────────────────────────

    pub fn list_subcategories(&self, category: &str) -> Result<Vec<String>> {
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT DISTINCT subcategory FROM materials
                 WHERE category = ?1 AND subcategory IS NOT NULL
                 ORDER BY subcategory",
            )?;
            let rows = stmt
                .query_map([category], |r| r.get::<_, String>(0))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    // ── FTS search ───────────────────────────────────────────────────────

    pub fn search_materials(&self, query: &str) -> Result<Vec<String>> {
        self.with_conn(|c| {
            // Check if FTS table exists
            let has_fts: bool = c
                .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='materials_fts'")?
                .query_row([], |r| r.get::<_, i64>(0))
                .optional()?
                .is_some();
            if !has_fts {
                // Fallback: LIKE search on name
                let pattern = format!("%{query}%");
                let mut stmt = c.prepare(
                    "SELECT id FROM materials WHERE name LIKE ?1 ORDER BY name",
                )?;
                let rows = stmt
                    .query_map([&pattern], |r| r.get::<_, String>(0))?
                    .collect::<rusqlite::Result<Vec<_>>>()?;
                return Ok(rows);
            }
            let mut stmt = c.prepare(
                "SELECT material_id FROM materials_fts WHERE materials_fts MATCH ?1",
            )?;
            let rows = stmt
                .query_map([query], |r| r.get::<_, String>(0))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })
    }

    pub fn rebuild_fts(&self) -> Result<()> {
        self.with_conn_mut(|c| {
            let tx = c.transaction()?;
            // Create FTS table if it doesn't exist
            tx.execute_batch(
                "CREATE VIRTUAL TABLE IF NOT EXISTS materials_fts USING fts5(
                    material_id UNINDEXED,
                    name,
                    category,
                    subcategory,
                    tags,
                    specs,
                    knowledge_body
                );"
            )?;
            tx.execute("DELETE FROM materials_fts", [])?;
            tx.execute_batch(
                "INSERT INTO materials_fts (material_id, name, category, subcategory, tags, specs, knowledge_body)
                 SELECT
                     m.id,
                     m.name,
                     m.category,
                     COALESCE(m.subcategory, ''),
                     COALESCE((SELECT GROUP_CONCAT(t.label, ' ')
                               FROM material_tags mt
                               JOIN tags t ON t.id = mt.tag_id
                               WHERE mt.material_id = m.id), ''),
                     COALESCE((SELECT GROUP_CONCAT(ms.spec_key || ' ' || ms.spec_value, ' ')
                               FROM material_specs ms
                               WHERE ms.material_id = m.id), ''),
                     ''
                 FROM materials m;"
            )?;
            tx.commit()?;
            Ok(())
        })
    }
}

#[derive(Debug, Clone)]
pub struct RefreshLogEntry {
    pub material_id: String,
    pub refreshed_at: DateTime<Utc>,
    pub ok: bool,
    pub price_usd: Option<f64>,
    pub history_inserted: i64,
    pub error: Option<String>,
}

fn material_from_row(r: &Row<'_>) -> rusqlite::Result<Material> {
    let category_str: String = r.get(3)?;
    let source_type_str: String = r.get(5)?;
    let source_config_str: String = r.get(6)?;
    let multiplier_raw: Option<f64> = r.get(10)?;
    Ok(Material {
        id: r.get(0)?,
        parent_id: r.get(1)?,
        name: r.get(2)?,
        category: Category::from_str(&category_str).ok_or_else(|| {
            rusqlite::Error::FromSqlConversionFailure(
                3,
                rusqlite::types::Type::Text,
                Box::<dyn std::error::Error + Send + Sync>::from(format!(
                    "unknown category {category_str}"
                )),
            )
        })?,
        unit: r.get(4)?,
        source_type: SourceType::from_str(&source_type_str).ok_or_else(|| {
            rusqlite::Error::FromSqlConversionFailure(
                5,
                rusqlite::types::Type::Text,
                Box::<dyn std::error::Error + Send + Sync>::from(format!(
                    "unknown source_type {source_type_str}"
                )),
            )
        })?,
        source_config: serde_json::from_str(&source_config_str).map_err(|e| {
            rusqlite::Error::FromSqlConversionFailure(
                6,
                rusqlite::types::Type::Text,
                Box::new(e),
            )
        })?,
        knowledge_path: r.get(7)?,
        is_active: r.get::<_, i64>(8)? != 0,
        display_order: r.get(9)?,
        unit_multiplier: multiplier_raw.unwrap_or(1.0),
        image_path: r.get(11)?,
        subcategory: r.get(12)?,
        description: r.get(13)?,
    })
}

fn price_from_row(r: &Row<'_>) -> rusqlite::Result<PricePoint> {
    let date_str: String = r.get(1)?;
    let observed_at = NaiveDate::parse_from_str(&date_str, "%Y-%m-%d").map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(
            1,
            rusqlite::types::Type::Text,
            Box::new(e),
        )
    })?;
    Ok(PricePoint {
        material_id: r.get(0)?,
        observed_at,
        price_usd: r.get(2)?,
        source: r.get(3)?,
    })
}

fn refresh_from_row(r: &Row<'_>) -> rusqlite::Result<RefreshLogEntry> {
    let ts: String = r.get(1)?;
    let refreshed_at = DateTime::parse_from_rfc3339(&ts)
        .map_err(|e| {
            rusqlite::Error::FromSqlConversionFailure(
                1,
                rusqlite::types::Type::Text,
                Box::new(e),
            )
        })?
        .with_timezone(&Utc);
    Ok(RefreshLogEntry {
        material_id: r.get(0)?,
        refreshed_at,
        ok: r.get::<_, i64>(2)? != 0,
        price_usd: r.get(3)?,
        history_inserted: r.get(4)?,
        error: r.get(5)?,
    })
}

const SCHEMA_V1: &str = r#"
CREATE TABLE materials (
    id              TEXT PRIMARY KEY,
    parent_id       TEXT REFERENCES materials(id) ON DELETE SET NULL,
    name            TEXT NOT NULL,
    category        TEXT NOT NULL,
    unit            TEXT NOT NULL,
    source_type     TEXT NOT NULL,
    source_config   TEXT NOT NULL,
    knowledge_path  TEXT,
    is_active       INTEGER NOT NULL DEFAULT 1,
    display_order   INTEGER NOT NULL DEFAULT 0,
    unit_multiplier REAL NOT NULL DEFAULT 1.0
);
CREATE INDEX idx_materials_category ON materials(category, display_order);
CREATE INDEX idx_materials_parent ON materials(parent_id);

CREATE TABLE prices (
    material_id  TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    observed_at  TEXT NOT NULL,
    price_usd    REAL NOT NULL,
    source       TEXT NOT NULL,
    PRIMARY KEY (material_id, observed_at)
);
CREATE INDEX idx_prices_observed ON prices(observed_at DESC);

CREATE TABLE tags (
    id    TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    color TEXT NOT NULL
);

CREATE TABLE material_tags (
    material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (material_id, tag_id)
);

CREATE TABLE suppliers (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    material_id     TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    url             TEXT NOT NULL,
    min_order_qty   REAL,
    min_order_unit  TEXT,
    min_order_usd   REAL,
    notes           TEXT
);
CREATE INDEX idx_suppliers_material ON suppliers(material_id);

CREATE TABLE industry_uses (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    material_id   TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    company       TEXT,
    product       TEXT,
    role          TEXT,
    reference_url TEXT
);
CREATE INDEX idx_industry_uses_material ON industry_uses(material_id);

CREATE TABLE related_materials (
    material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    related_id  TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    relation    TEXT NOT NULL,
    notes       TEXT,
    PRIMARY KEY (material_id, related_id)
);

CREATE TABLE bom_templates (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    description TEXT
);

CREATE TABLE bom_items (
    bom_id      TEXT NOT NULL REFERENCES bom_templates(id) ON DELETE CASCADE,
    material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    qty         REAL NOT NULL,
    unit        TEXT NOT NULL,
    notes       TEXT,
    PRIMARY KEY (bom_id, material_id)
);

CREATE TABLE refresh_log (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    material_id       TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    refreshed_at      TEXT NOT NULL,
    ok                INTEGER NOT NULL,
    price_usd         REAL,
    history_inserted  INTEGER NOT NULL DEFAULT 0,
    error             TEXT
);
CREATE INDEX idx_refresh_log_material ON refresh_log(material_id, refreshed_at DESC);
"#;

const SCHEMA_V2: &str = "
ALTER TABLE materials ADD COLUMN image_path TEXT;
ALTER TABLE materials ADD COLUMN subcategory TEXT;
ALTER TABLE materials ADD COLUMN description TEXT;
ALTER TABLE suppliers ADD COLUMN lead_time_days INTEGER;
ALTER TABLE suppliers ADD COLUMN lead_time_notes TEXT;

CREATE TABLE material_specs (
    material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    spec_key TEXT NOT NULL,
    spec_value TEXT NOT NULL,
    spec_unit TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (material_id, spec_key)
);
CREATE INDEX idx_specs_key ON material_specs(spec_key);

CREATE TABLE price_tiers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    supplier_id INTEGER REFERENCES suppliers(id) ON DELETE CASCADE,
    min_qty REAL NOT NULL,
    max_qty REAL,
    unit TEXT NOT NULL,
    price_usd REAL NOT NULL,
    notes TEXT
);
CREATE INDEX idx_price_tiers_material ON price_tiers(material_id);

CREATE TABLE certifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    standard TEXT,
    notes TEXT
);
CREATE INDEX idx_certs_material ON certifications(material_id);
";

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_db() -> Db {
        let dir = tempfile::tempdir().expect("tmp dir");
        let path = dir.into_path().join("atlas.db");
        Db::open(path).expect("open db")
    }

    #[test]
    fn migrations_run() {
        let _db = tmp_db();
    }

    #[test]
    fn upsert_and_list_material() {
        let db = tmp_db();
        let m = Material {
            id: "copper".into(),
            parent_id: None,
            name: "Copper".into(),
            category: Category::Metals,
            unit: "lb".into(),
            source_type: SourceType::Yahoo,
            source_config: serde_json::json!({"ticker": "HG=F"}),
            knowledge_path: Some("materials/copper.md".into()),
            is_active: true,
            display_order: 1,
            unit_multiplier: 1.0,
            image_path: None,
            subcategory: None,
            description: None,
        };
        db.upsert_material(&m).unwrap();
        let listed = db.list_active_materials().unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, "copper");
    }

    #[test]
    fn upsert_prices_and_history() {
        let db = tmp_db();
        let m = Material {
            id: "gold".into(),
            parent_id: None,
            name: "Gold".into(),
            category: Category::Metals,
            unit: "oz_t".into(),
            source_type: SourceType::Yahoo,
            source_config: serde_json::json!({"ticker": "GC=F"}),
            knowledge_path: None,
            is_active: true,
            display_order: 2,
            unit_multiplier: 1.0,
            image_path: None,
            subcategory: None,
            description: None,
        };
        db.upsert_material(&m).unwrap();
        let pts = vec![
            PricePoint {
                material_id: "gold".into(),
                observed_at: NaiveDate::from_ymd_opt(2026, 5, 1).unwrap(),
                price_usd: 2400.0,
                source: "yahoo".into(),
            },
            PricePoint {
                material_id: "gold".into(),
                observed_at: NaiveDate::from_ymd_opt(2026, 5, 2).unwrap(),
                price_usd: 2410.5,
                source: "yahoo".into(),
            },
        ];
        let n = db.upsert_prices("gold", &pts).unwrap();
        assert_eq!(n, 2);
        let history = db.price_history("gold").unwrap();
        assert_eq!(history.len(), 2);
        assert!((history[1].price_usd - 2410.5).abs() < 1e-9);

        // Idempotent upsert with updated price
        let revised = vec![PricePoint {
            material_id: "gold".into(),
            observed_at: NaiveDate::from_ymd_opt(2026, 5, 2).unwrap(),
            price_usd: 2415.0,
            source: "yahoo".into(),
        }];
        db.upsert_prices("gold", &revised).unwrap();
        let history = db.price_history("gold").unwrap();
        assert_eq!(history.len(), 2);
        assert!((history[1].price_usd - 2415.0).abs() < 1e-9);
    }
}
