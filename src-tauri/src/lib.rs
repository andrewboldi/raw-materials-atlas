pub mod commands;
pub mod db;
pub mod error;
pub mod fetcher;
pub mod models;
pub mod scheduler;
pub mod seed;
pub mod state;
pub mod stats;

use std::sync::Arc;

use tracing::info;
use tracing_subscriber::EnvFilter;

use crate::db::Db;
use crate::fetcher::build_http_client;
use crate::seed::{apply_seed, seed_dir};
use crate::state::AppState;

pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| EnvFilter::new("raw_materials_atlas_lib=info,warn")),
        )
        .init();

    let db_path = dirs::data_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("raw-materials-atlas")
        .join("atlas.db");
    info!("database: {}", db_path.display());

    let db = Db::open(&db_path).expect("failed to open database");

    let sdir = seed_dir();
    info!("seed dir: {}", sdir.display());
    match apply_seed(&db, &sdir) {
        Ok(s) => info!(
            "seed: {} materials, {} tags, {} tag-links",
            s.materials, s.tags, s.tag_links
        ),
        Err(e) => tracing::warn!("seed load skipped: {e}"),
    }

    let http = build_http_client().expect("failed to build HTTP client");
    let app_state = AppState::new(db, http);
    let state_for_scheduler = Arc::new(app_state.clone());

    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .manage(app_state)
        .setup(move |_app| {
            scheduler::spawn_background_refresh(state_for_scheduler);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_materials,
            commands::get_material_detail,
            commands::list_tags,
            commands::refresh_all,
            commands::refresh_one,
            commands::get_price_history,
            commands::get_last_refresh_time,
            commands::read_knowledge_sheet,
            commands::list_all_materials,
            commands::upsert_material_cmd,
            commands::delete_material_cmd,
            commands::upsert_supplier_cmd,
            commands::delete_supplier_cmd,
            commands::upsert_industry_use_cmd,
            commands::delete_industry_use_cmd,
            commands::set_related_materials_cmd,
            commands::upsert_tag_cmd,
            commands::set_material_tags_cmd,
            commands::list_bom_templates,
            commands::get_bom_detail,
            commands::create_bom_template,
            commands::clone_bom_template,
            commands::update_bom_template,
            commands::delete_bom_template,
            commands::add_bom_item,
            commands::update_bom_item,
            commands::remove_bom_item,
            commands::search_materials,
            commands::list_material_specs,
            commands::upsert_material_spec,
            commands::delete_material_spec,
            commands::list_price_tiers,
            commands::upsert_price_tier,
            commands::delete_price_tier,
            commands::list_certifications,
            commands::upsert_certification,
            commands::delete_certification,
            commands::list_subcategories,
        ])
        .run(tauri::generate_context!())
        .expect("failed to run tauri application");
}
