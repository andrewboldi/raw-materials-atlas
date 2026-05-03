//! Pluggable fetchers. Each `SourceType` resolves to one async function that
//! returns a `FetchedSeries` (current price + 1y daily history).

pub mod static_source;
pub mod yahoo;

use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use std::time::Duration;

use crate::error::{Error, Result};
use crate::models::{Material, SourceType};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FetchedSeries {
    pub current_price: f64,
    pub currency: String,
    /// Daily closes in ascending date order. Native units (raw from the source).
    pub history: Vec<(NaiveDate, f64)>,
    /// Identifier of the upstream data source (e.g. "yahoo:GC=F").
    pub source_label: String,
}

impl FetchedSeries {
    pub fn ensure_usd(self) -> Result<Self> {
        if self.currency.eq_ignore_ascii_case("USD") {
            Ok(self)
        } else {
            Err(Error::SourceUnavailable {
                material: self.source_label,
                reason: format!("unsupported currency: {}", self.currency),
            })
        }
    }
}

/// Lazily-built reqwest client tuned for the public endpoints we hit.
pub fn build_http_client() -> Result<reqwest::Client> {
    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(20))
        .connect_timeout(Duration::from_secs(8))
        .pool_max_idle_per_host(4)
        .gzip(true)
        .brotli(true)
        .build()?;
    Ok(client)
}

pub const USER_AGENT: &str =
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) \
     Chrome/126.0.0.0 Safari/537.36 RawMaterialsAtlas/0.1";

/// Dispatch to the implementation matching `material.source_type`.
pub async fn fetch_for(material: &Material, http: &reqwest::Client) -> Result<FetchedSeries> {
    match material.source_type {
        SourceType::Yahoo => yahoo::fetch(material, http).await,
        SourceType::Static => static_source::fetch(material, http).await,
        SourceType::Manual => Err(Error::SourceUnavailable {
            material: material.id.clone(),
            reason: "manual source — enter price via the catalog page".into(),
        }),
        other => Err(Error::SourceUnavailable {
            material: material.id.clone(),
            reason: format!(
                "source type '{}' requires API keys not configured in this build",
                other.as_str()
            ),
        }),
    }
}
