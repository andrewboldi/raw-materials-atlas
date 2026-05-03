//! On-startup catch-up refresh and periodic background refresh while the app is
//! running. Uses a simple `tokio::time::interval` rather than a full cron
//! scheduler — the app may not be running at 06:00, so we just check "are any
//! prices older than 24 h?" every 6 hours and on first launch.

use std::sync::Arc;
use std::time::Duration;

use chrono::Utc;
use tracing::{info, warn};

use crate::commands::do_refresh;
use crate::db::Db;
use crate::state::AppState;

const REFRESH_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60); // 6 h
const STALE_THRESHOLD_SECS: i64 = 23 * 60 * 60; // 23 h

/// Spawn a background task that:
/// 1. Immediately checks if a refresh is needed (first launch or stale data).
/// 2. Repeats every 6 hours while the app is running.
///
/// The task respects `AppState::refresh_lock` so it won't collide with
/// manual refreshes triggered by the user.
pub fn spawn_background_refresh(state: Arc<AppState>) {
    tauri::async_runtime::spawn(async move {
        // Initial startup check — small delay to let the window render first.
        tokio::time::sleep(Duration::from_secs(3)).await;
        run_if_stale(&state).await;

        let mut interval = tokio::time::interval(REFRESH_INTERVAL);
        interval.tick().await; // consume the first immediate tick
        loop {
            interval.tick().await;
            run_if_stale(&state).await;
        }
    });
}

async fn run_if_stale(state: &AppState) {
    if !needs_refresh(&state.db) {
        info!("scheduler: prices are fresh, skipping refresh");
        return;
    }
    let Ok(_guard) = state.refresh_lock.try_lock() else {
        info!("scheduler: refresh already in progress, skipping");
        return;
    };
    info!("scheduler: starting background refresh");
    match do_refresh(&state.db, &state.http).await {
        Ok(summary) => {
            *state.last_full_refresh.write() = Some(summary.finished_at);
            info!(
                "scheduler: refresh complete — {}/{} ok, {} failed",
                summary.ok, summary.total, summary.failed
            );
        }
        Err(e) => {
            warn!("scheduler: refresh failed — {e}");
        }
    }
}

/// Returns `true` if any active material has no price data or has prices older
/// than `STALE_THRESHOLD_SECS`.
fn needs_refresh(db: &Db) -> bool {
    let materials = match db.list_active_materials() {
        Ok(m) => m,
        Err(e) => {
            warn!("scheduler: can't list materials: {e}");
            return true;
        }
    };
    if materials.is_empty() {
        return false;
    }
    let cutoff = Utc::now() - chrono::Duration::seconds(STALE_THRESHOLD_SECS);
    for mat in &materials {
        match db.last_refresh(&mat.id) {
            Ok(Some(entry)) => {
                if entry.refreshed_at < cutoff {
                    return true;
                }
            }
            Ok(None) => return true,
            Err(_) => return true,
        }
    }
    false
}
