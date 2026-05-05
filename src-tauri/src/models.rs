//! Domain types shared between DB layer, IPC commands, and the frontend.

use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum Category {
    Metals,
    Electronics,
    Construction,
    Polymers,
    Chemicals,
}

impl Category {
    pub fn as_str(self) -> &'static str {
        match self {
            Category::Metals => "metals",
            Category::Electronics => "electronics",
            Category::Construction => "construction",
            Category::Polymers => "polymers",
            Category::Chemicals => "chemicals",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        Some(match s {
            "metals" => Category::Metals,
            "electronics" => Category::Electronics,
            "construction" => Category::Construction,
            "polymers" => Category::Polymers,
            "chemicals" => Category::Chemicals,
            _ => return None,
        })
    }

    pub fn display_column(self) -> u8 {
        match self {
            Category::Metals => 0,
            Category::Electronics | Category::Polymers => 1,
            Category::Construction | Category::Chemicals => 2,
        }
    }
}

/// Where a price comes from. Determines which fetcher pulls it.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SourceType {
    Yahoo,
    AlphaVantage,
    Westmetall,
    TradingEconomics,
    Digikey,
    Mouser,
    ScrapeMcmaster,
    ScrapeHomeDepot,
    Static,
    Manual,
}

impl SourceType {
    pub fn as_str(self) -> &'static str {
        match self {
            SourceType::Yahoo => "yahoo",
            SourceType::AlphaVantage => "alpha_vantage",
            SourceType::Westmetall => "westmetall",
            SourceType::TradingEconomics => "trading_economics",
            SourceType::Digikey => "digikey",
            SourceType::Mouser => "mouser",
            SourceType::ScrapeMcmaster => "scrape_mcmaster",
            SourceType::ScrapeHomeDepot => "scrape_home_depot",
            SourceType::Static => "static",
            SourceType::Manual => "manual",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        Some(match s {
            "yahoo" => SourceType::Yahoo,
            "alpha_vantage" => SourceType::AlphaVantage,
            "westmetall" => SourceType::Westmetall,
            "trading_economics" => SourceType::TradingEconomics,
            "digikey" => SourceType::Digikey,
            "mouser" => SourceType::Mouser,
            "scrape_mcmaster" => SourceType::ScrapeMcmaster,
            "scrape_home_depot" => SourceType::ScrapeHomeDepot,
            "static" => SourceType::Static,
            "manual" => SourceType::Manual,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Material {
    pub id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub category: Category,
    pub unit: String,
    pub source_type: SourceType,
    pub source_config: serde_json::Value,
    pub knowledge_path: Option<String>,
    pub is_active: bool,
    pub display_order: i64,
    /// Optional multiplier to convert from the source's native quote unit to this
    /// row's `unit`. E.g. Yahoo HG=F is USD/lb already → 1.0; ALI=F is USD/MT →
    /// to convert to USD/kg the multiplier is 1/1000. Stored in source_config too,
    /// but kept on the struct for ergonomics.
    #[serde(default)]
    pub unit_multiplier: f64,
    pub image_path: Option<String>,
    pub subcategory: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PricePoint {
    pub material_id: String,
    pub observed_at: NaiveDate,
    pub price_usd: f64,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MaterialView {
    pub material: Material,
    pub current_price: Option<f64>,
    pub current_observed_at: Option<NaiveDate>,
    pub change_pct_1d: Option<f64>,
    pub z_score_1y: Option<f64>,
    pub history_points: usize,
    pub last_refresh_at: Option<DateTime<Utc>>,
    pub last_refresh_ok: bool,
    pub last_refresh_error: Option<String>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tag {
    pub id: String,
    pub label: String,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Supplier {
    pub id: i64,
    pub material_id: String,
    pub name: String,
    pub url: String,
    pub min_order_qty: Option<f64>,
    pub min_order_unit: Option<String>,
    pub min_order_usd: Option<f64>,
    pub notes: Option<String>,
    pub lead_time_days: Option<i64>,
    pub lead_time_notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IndustryUse {
    pub id: i64,
    pub material_id: String,
    pub company: Option<String>,
    pub product: Option<String>,
    pub role: Option<String>,
    pub reference_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RelatedMaterial {
    pub material_id: String,
    pub related_id: String,
    pub relation: String,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MaterialSpec {
    pub material_id: String,
    pub spec_key: String,
    pub spec_value: String,
    pub spec_unit: Option<String>,
    pub sort_order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PriceTier {
    pub id: i64,
    pub material_id: String,
    pub supplier_id: Option<i64>,
    pub min_qty: f64,
    pub max_qty: Option<f64>,
    pub unit: String,
    pub price_usd: f64,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Certification {
    pub id: i64,
    pub material_id: String,
    pub name: String,
    pub standard: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BomTemplate {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BomItem {
    pub bom_id: String,
    pub material_id: String,
    pub qty: f64,
    pub unit: String,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BomItemView {
    pub bom_id: String,
    pub material_id: String,
    pub material_name: String,
    pub qty: f64,
    pub unit: String,
    pub notes: Option<String>,
    pub current_price: Option<f64>,
    pub line_total: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BomDetailResponse {
    pub template: BomTemplate,
    pub items: Vec<BomItemView>,
    pub grand_total: f64,
    pub as_of: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RefreshOutcome {
    pub material_id: String,
    pub ok: bool,
    pub price: Option<f64>,
    pub error: Option<String>,
    pub history_inserted: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RefreshSummary {
    pub started_at: DateTime<Utc>,
    pub finished_at: DateTime<Utc>,
    pub total: usize,
    pub ok: usize,
    pub failed: usize,
    pub outcomes: Vec<RefreshOutcome>,
}
