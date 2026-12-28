mod access;
mod commands;
mod container;
mod error;
mod recovery;

use std::path::PathBuf;

use tauri::Manager;

use access::{Access, is_project};
use commands::{LaunchFile, RecoveryState};
use recovery::Recovery;

fn launch_path() -> Option<PathBuf> {
    let path = std::path::absolute(std::env::args_os().nth(1)?).ok()?;
    (is_project(&path) && path.is_file()).then_some(path)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let access = Access::load(app.path().app_data_dir()?.join("recent.json"));
            let launch = launch_path();
            if let Some(path) = &launch {
                access.grant(path);
            }
            app.manage(access);
            app.manage(RecoveryState(
                Recovery::start(app.path().app_data_dir()?.join("recovery")).ok(),
            ));
            app.manage(LaunchFile(launch.map(|p| p.to_string_lossy().into_owned())));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::launch_file,
            commands::pick_project,
            commands::pick_save_path,
            commands::read_project,
            commands::parse_project,
            commands::write_project,
            commands::list_recent,
            commands::remove_recent,
            commands::recent_thumbnail,
            commands::store_recovery,
            commands::clear_recovery,
            commands::find_recovery,
            commands::read_recovery,
            commands::discard_recovery,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start PlanaSlyde");
}
