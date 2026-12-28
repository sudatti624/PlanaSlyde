mod access;
mod commands;
mod container;
mod error;
mod mcp;
mod recovery;

use std::path::PathBuf;

use tauri::{Manager, WebviewWindowBuilder};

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
            app.manage(mcp::Mcp::new(
                app.path().app_data_dir()?.join("mcp.json"),
                app.handle().clone(),
            ));
            app.manage(LaunchFile(launch.map(|p| p.to_string_lossy().into_owned())));
            // Built here because the configuration cannot allow the paste command of the menu.
            let window = app.config().app.windows.first().ok_or("no window configured")?.clone();
            WebviewWindowBuilder::from_config(app.handle(), &window)?
                .enable_clipboard_access()
                .build()?;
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
            mcp::mcp_status,
            mcp::mcp_ready,
            mcp::mcp_configure,
            mcp::mcp_add_client,
            mcp::mcp_rotate_token,
            mcp::mcp_remove_client,
            mcp::mcp_set_permissions,
            mcp::mcp_reply,
            mcp::mcp_test,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start PlanaSlyde");
}
