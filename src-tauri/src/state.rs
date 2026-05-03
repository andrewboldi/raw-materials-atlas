//! Shared application state injected into Tauri commands.

use std::sync::Arc;

use chrono::{DateTime, Utc};
use parking_lot::RwLock;

use crate::db::Db;

/// Process-wide singleton accessible from every Tauri command via
/// `tauri::State<'_, AppState>`.
#[derive(Clone)]
pub struct AppState {
    pub db: Db,
    pub http: reqwest::Client,
    pub last_full_refresh: Arc<RwLock<Option<DateTime<Utc>>>>,
    pub refresh_lock: Arc<tokio::sync::Mutex<()>>,
}

impl AppState {
    pub fn new(db: Db, http: reqwest::Client) -> Self {
        Self {
            db,
            http,
            last_full_refresh: Arc::new(RwLock::new(None)),
            refresh_lock: Arc::new(tokio::sync::Mutex::new(())),
        }
    }
}
