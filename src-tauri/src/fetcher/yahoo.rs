//! Yahoo Finance unofficial chart endpoint client.
//!
//! Endpoint: `https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?range=1y&interval=1d`
//!
//! The same payload supplies both current price (`meta.regularMarketPrice`,
//! falling back to the last non-null `close`) and the trailing daily series.
//! No API key required; the endpoint enforces only soft rate limits — we throttle
//! ourselves at the call-site (see `commands::do_refresh`) and use a desktop
//! User-Agent to avoid being filtered.

use std::time::Duration;

use chrono::{DateTime, NaiveDate, Utc};
use serde::Deserialize;
use tokio::time::sleep;
use url::Url;

use crate::error::{Error, Result};
use crate::fetcher::FetchedSeries;
use crate::models::Material;

const QUERY_HOSTS: &[&str] = &[
    "https://query1.finance.yahoo.com",
    "https://query2.finance.yahoo.com",
];

#[derive(Debug, Deserialize)]
struct ChartEnvelope {
    chart: ChartBody,
}

#[derive(Debug, Deserialize)]
struct ChartBody {
    result: Option<Vec<ChartResult>>,
    error: Option<ChartError>,
}

#[derive(Debug, Deserialize)]
struct ChartError {
    code: String,
    description: String,
}

#[derive(Debug, Deserialize)]
struct ChartResult {
    meta: ChartMeta,
    timestamp: Option<Vec<i64>>,
    indicators: ChartIndicators,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct ChartMeta {
    currency: Option<String>,
    symbol: String,
    #[serde(rename = "regularMarketPrice")]
    regular_market_price: Option<f64>,
    #[serde(rename = "previousClose")]
    previous_close: Option<f64>,
    #[serde(rename = "chartPreviousClose")]
    chart_previous_close: Option<f64>,
}

#[derive(Debug, Deserialize)]
struct ChartIndicators {
    quote: Vec<ChartQuote>,
}

#[derive(Debug, Deserialize)]
struct ChartQuote {
    close: Vec<Option<f64>>,
}

#[derive(Debug, Clone)]
pub struct YahooConfig {
    pub ticker: String,
    pub range: &'static str,
    pub interval: &'static str,
}

impl YahooConfig {
    pub fn from_material(material: &Material) -> Result<Self> {
        let ticker = material
            .source_config
            .get("ticker")
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                Error::Config(format!(
                    "material {} is yahoo-sourced but missing source_config.ticker",
                    material.id
                ))
            })?
            .to_string();
        let range = match material
            .source_config
            .get("range")
            .and_then(|v| v.as_str())
            .unwrap_or("1y")
        {
            "1d" => "1d",
            "5d" => "5d",
            "1mo" => "1mo",
            "3mo" => "3mo",
            "6mo" => "6mo",
            "1y" => "1y",
            "2y" => "2y",
            "5y" => "5y",
            "10y" => "10y",
            "max" => "max",
            other => {
                return Err(Error::Config(format!(
                    "invalid yahoo range '{other}' for {}",
                    material.id
                )))
            }
        };
        let interval = match material
            .source_config
            .get("interval")
            .and_then(|v| v.as_str())
            .unwrap_or("1d")
        {
            "1d" => "1d",
            "1wk" => "1wk",
            "1mo" => "1mo",
            other => {
                return Err(Error::Config(format!(
                    "invalid yahoo interval '{other}' for {}",
                    material.id
                )))
            }
        };
        Ok(Self {
            ticker,
            range,
            interval,
        })
    }

    pub fn url(&self, host: &str) -> Result<Url> {
        let raw = format!("{host}/v8/finance/chart/{}", urlencoding::encode_path(&self.ticker));
        let mut url = Url::parse(&raw).map_err(|e| Error::Config(e.to_string()))?;
        url.query_pairs_mut()
            .append_pair("range", self.range)
            .append_pair("interval", self.interval)
            .append_pair("includePrePost", "false")
            .append_pair("events", "div,splits");
        Ok(url)
    }
}

mod urlencoding {
    /// Minimal path-segment escaper for ticker symbols (covers `=`, `^`, etc.)
    pub fn encode_path(s: &str) -> String {
        let mut out = String::with_capacity(s.len());
        for b in s.bytes() {
            let safe = matches!(
                b,
                b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'='
            );
            if safe {
                out.push(b as char);
            } else {
                out.push_str(&format!("%{:02X}", b));
            }
        }
        out
    }
}

pub async fn fetch(material: &Material, http: &reqwest::Client) -> Result<FetchedSeries> {
    let cfg = YahooConfig::from_material(material)?;
    let envelope = fetch_chart(&cfg, http).await?;
    parse_envelope(envelope, &cfg)
}

async fn fetch_chart(cfg: &YahooConfig, http: &reqwest::Client) -> Result<ChartEnvelope> {
    let mut last_err: Option<Error> = None;
    let mut attempt = 0u32;
    let max_attempts = 3u32;
    while attempt < max_attempts {
        let host = QUERY_HOSTS[attempt as usize % QUERY_HOSTS.len()];
        let url = cfg.url(host)?;
        let res = http
            .get(url.clone())
            .header("Accept", "application/json")
            .header("Accept-Language", "en-US,en;q=0.9")
            .send()
            .await;
        match res {
            Ok(resp) => {
                let status = resp.status();
                if status.is_success() {
                    let body: ChartEnvelope = resp.json().await.map_err(|e| {
                        Error::Parse(format!("yahoo {} json: {e}", cfg.ticker))
                    })?;
                    return Ok(body);
                }
                if status.as_u16() == 429 || status.is_server_error() {
                    last_err = Some(Error::HttpStatus {
                        status: status.as_u16(),
                        url: url.to_string(),
                    });
                    attempt += 1;
                    sleep(backoff_for(attempt)).await;
                    continue;
                }
                return Err(Error::HttpStatus {
                    status: status.as_u16(),
                    url: url.to_string(),
                });
            }
            Err(err) => {
                last_err = Some(Error::Network(err));
                attempt += 1;
                sleep(backoff_for(attempt)).await;
                continue;
            }
        }
    }
    Err(last_err.unwrap_or_else(|| {
        Error::SourceUnavailable {
            material: cfg.ticker.clone(),
            reason: "exhausted retries".into(),
        }
    }))
}

fn backoff_for(attempt: u32) -> Duration {
    let base = 600u64.saturating_mul(1u64 << attempt.min(4));
    Duration::from_millis(base)
}

fn parse_envelope(env: ChartEnvelope, cfg: &YahooConfig) -> Result<FetchedSeries> {
    if let Some(err) = env.chart.error {
        return Err(Error::SourceUnavailable {
            material: cfg.ticker.clone(),
            reason: format!("yahoo error {}: {}", err.code, err.description),
        });
    }
    let mut results = env.chart.result.ok_or_else(|| {
        Error::Parse(format!("yahoo {} returned no chart.result", cfg.ticker))
    })?;
    if results.is_empty() {
        return Err(Error::Parse(format!(
            "yahoo {} returned empty chart.result",
            cfg.ticker
        )));
    }
    let result = results.remove(0);
    let timestamps = result
        .timestamp
        .ok_or_else(|| Error::Parse(format!("yahoo {} missing timestamps", cfg.ticker)))?;
    let quote = result
        .indicators
        .quote
        .into_iter()
        .next()
        .ok_or_else(|| Error::Parse(format!("yahoo {} missing indicators.quote", cfg.ticker)))?;
    if timestamps.len() != quote.close.len() {
        return Err(Error::Parse(format!(
            "yahoo {}: timestamp/close length mismatch ({} vs {})",
            cfg.ticker,
            timestamps.len(),
            quote.close.len()
        )));
    }
    let mut history: Vec<(NaiveDate, f64)> = Vec::with_capacity(timestamps.len());
    for (ts, close) in timestamps.iter().zip(quote.close.iter()) {
        let Some(price) = *close else { continue };
        if !price.is_finite() || price <= 0.0 {
            continue;
        }
        let date = ts_to_date(*ts)?;
        history.push((date, price));
    }
    if history.is_empty() {
        return Err(Error::Parse(format!(
            "yahoo {}: no usable closes in series",
            cfg.ticker
        )));
    }
    history.sort_by_key(|(d, _)| *d);
    history.dedup_by_key(|(d, _)| *d);

    let last_close = history.last().map(|(_, p)| *p).expect("non-empty");
    let current_price = result
        .meta
        .regular_market_price
        .filter(|p| p.is_finite() && *p > 0.0)
        .unwrap_or(last_close);

    let currency = result
        .meta
        .currency
        .clone()
        .unwrap_or_else(|| "USD".to_string());

    Ok(FetchedSeries {
        current_price,
        currency,
        history,
        source_label: format!("yahoo:{}", cfg.ticker),
    })
}

fn ts_to_date(ts: i64) -> Result<NaiveDate> {
    let dt = DateTime::<Utc>::from_timestamp(ts, 0)
        .ok_or_else(|| Error::Parse(format!("invalid timestamp {ts}")))?;
    Ok(dt.date_naive())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn material(ticker: &str) -> Material {
        Material {
            id: ticker.to_string(),
            parent_id: None,
            name: ticker.to_string(),
            category: crate::models::Category::Metals,
            unit: "oz_t".into(),
            source_type: crate::models::SourceType::Yahoo,
            source_config: json!({"ticker": ticker}),
            knowledge_path: None,
            is_active: true,
            display_order: 0,
            unit_multiplier: 1.0,
            image_path: None,
            subcategory: None,
            description: None,
        }
    }

    #[test]
    fn config_extracts_ticker_and_defaults() {
        let cfg = YahooConfig::from_material(&material("GC=F")).unwrap();
        assert_eq!(cfg.ticker, "GC=F");
        assert_eq!(cfg.range, "1y");
        assert_eq!(cfg.interval, "1d");
    }

    #[test]
    fn config_rejects_invalid_range() {
        let mut m = material("GC=F");
        m.source_config = json!({"ticker": "GC=F", "range": "bogus"});
        assert!(YahooConfig::from_material(&m).is_err());
    }

    #[test]
    fn config_url_encodes_ticker() {
        let cfg = YahooConfig::from_material(&material("GC=F")).unwrap();
        let url = cfg.url("https://query1.finance.yahoo.com").unwrap();
        assert!(url.as_str().contains("/v8/finance/chart/GC=F"));
        assert!(url.as_str().contains("range=1y"));
        assert!(url.as_str().contains("interval=1d"));
    }

    #[test]
    fn parse_envelope_extracts_history_and_meta() {
        let env: ChartEnvelope = serde_json::from_value(json!({
            "chart": {
                "result": [{
                    "meta": {
                        "currency": "USD",
                        "symbol": "GC=F",
                        "regularMarketPrice": 2401.5,
                        "previousClose": 2398.0,
                        "chartPreviousClose": 2390.0
                    },
                    "timestamp": [1714521600, 1714608000, 1714694400],
                    "indicators": {
                        "quote": [{
                            "close": [2390.0, null, 2401.5]
                        }]
                    }
                }],
                "error": null
            }
        }))
        .unwrap();
        let cfg = YahooConfig {
            ticker: "GC=F".into(),
            range: "1y",
            interval: "1d",
        };
        let s = parse_envelope(env, &cfg).unwrap();
        assert_eq!(s.currency, "USD");
        assert!((s.current_price - 2401.5).abs() < 1e-9);
        assert_eq!(s.history.len(), 2);
        assert_eq!(s.source_label, "yahoo:GC=F");
        assert!((s.history[0].1 - 2390.0).abs() < 1e-9);
        assert!((s.history[1].1 - 2401.5).abs() < 1e-9);
    }

    #[test]
    fn parse_envelope_propagates_yahoo_error() {
        let env: ChartEnvelope = serde_json::from_value(json!({
            "chart": {
                "result": null,
                "error": {"code": "Not Found", "description": "No data found"}
            }
        }))
        .unwrap();
        let cfg = YahooConfig {
            ticker: "BOGUS".into(),
            range: "1y",
            interval: "1d",
        };
        let err = parse_envelope(env, &cfg).unwrap_err();
        assert!(matches!(err, Error::SourceUnavailable { .. }));
    }

    #[tokio::test]
    async fn fetch_handles_mocked_endpoint() {
        let mut server = mockito::Server::new_async().await;
        let body = serde_json::to_string(&json!({
            "chart": {
                "result": [{
                    "meta": {
                        "currency": "USD",
                        "symbol": "GC=F",
                        "regularMarketPrice": 2410.0
                    },
                    "timestamp": [1714521600, 1714608000],
                    "indicators": {
                        "quote": [{
                            "close": [2400.0, 2410.0]
                        }]
                    }
                }],
                "error": null
            }
        }))
        .unwrap();
        let _m = server
            .mock("GET", mockito::Matcher::Regex(r"^/v8/finance/chart/.*".to_string()))
            .with_status(200)
            .with_header("content-type", "application/json")
            .with_body(body)
            .create_async()
            .await;

        let http = reqwest::Client::builder()
            .user_agent(crate::fetcher::USER_AGENT)
            .timeout(Duration::from_secs(5))
            .build()
            .unwrap();
        let cfg = YahooConfig {
            ticker: "GC=F".into(),
            range: "1y",
            interval: "1d",
        };
        let url = cfg.url(&server.url()).unwrap();
        let env: ChartEnvelope = http.get(url).send().await.unwrap().json().await.unwrap();
        let s = parse_envelope(env, &cfg).unwrap();
        assert!((s.current_price - 2410.0).abs() < 1e-9);
        assert_eq!(s.history.len(), 2);
    }
}
