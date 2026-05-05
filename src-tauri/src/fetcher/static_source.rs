//! Static price source. Returns a fixed reference price from `source_config.static_price`.
//! Used for materials without free API access (rare earths, electronics, construction).

use chrono::Utc;

use crate::error::{Error, Result};
use crate::fetcher::FetchedSeries;
use crate::models::Material;

pub async fn fetch(material: &Material, _http: &reqwest::Client) -> Result<FetchedSeries> {
    let price = material
        .source_config
        .get("static_price")
        .and_then(|v| v.as_f64())
        .ok_or_else(|| {
            Error::Config(format!(
                "material {} is static-sourced but missing source_config.static_price",
                material.id
            ))
        })?;

    if !price.is_finite() || price <= 0.0 {
        return Err(Error::Config(format!(
            "material {} has invalid static_price: {price}",
            material.id
        )));
    }

    let currency = material
        .source_config
        .get("currency")
        .and_then(|v| v.as_str())
        .unwrap_or("USD")
        .to_string();

    let today = Utc::now().date_naive();

    Ok(FetchedSeries {
        current_price: price,
        currency,
        history: vec![(today, price)],
        source_label: format!("static:{}", material.id),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{Category, SourceType};
    use serde_json::json;

    fn static_material(id: &str, price: f64) -> Material {
        Material {
            id: id.to_string(),
            parent_id: None,
            name: id.to_string(),
            category: Category::Construction,
            unit: "kg".into(),
            source_type: SourceType::Static,
            source_config: json!({"static_price": price}),
            knowledge_path: None,
            is_active: true,
            display_order: 0,
            unit_multiplier: 1.0,
            image_path: None,
            subcategory: None,
            description: None,
        }
    }

    #[tokio::test]
    async fn fetch_returns_static_price() {
        let http = reqwest::Client::new();
        let mat = static_material("cement", 130.0);
        let series = fetch(&mat, &http).await.unwrap();
        assert!((series.current_price - 130.0).abs() < 1e-9);
        assert_eq!(series.currency, "USD");
        assert_eq!(series.history.len(), 1);
        assert_eq!(series.source_label, "static:cement");
    }

    #[tokio::test]
    async fn fetch_errors_on_missing_price() {
        let http = reqwest::Client::new();
        let mut mat = static_material("bad", 0.0);
        mat.source_config = json!({});
        assert!(fetch(&mat, &http).await.is_err());
    }

    #[tokio::test]
    async fn fetch_errors_on_zero_price() {
        let http = reqwest::Client::new();
        let mat = static_material("bad", 0.0);
        assert!(fetch(&mat, &http).await.is_err());
    }
}
