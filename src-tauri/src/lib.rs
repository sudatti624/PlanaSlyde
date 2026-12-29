mod access;
mod commands;
mod container;
mod error;
mod export;
mod fonts;
mod keys;
mod live;
mod mcp;
mod media;
mod office;
mod presenter;
mod recovery;
mod updates;
mod versions;

use std::path::PathBuf;

use tauri::{Manager, WebviewWindowBuilder, WindowEvent};

use access::{Access, is_project};
use commands::{LaunchFile, RecoveryState};
use media::Media;
use recovery::Recovery;

fn launch_path() -> Option<PathBuf> {
    let path = std::path::absolute(std::env::args_os().nth(1)?).ok()?;
    (is_project(&path) && path.is_file()).then_some(path)
}

pub fn run() {
    if std::env::args().any(|a| a == mcp::relay::FLAG) {
        let data = std::env::var_os("APPDATA").map(std::path::PathBuf::from).unwrap_or_default();
        mcp::relay::run(&data.join("org.planaslyde.app").join("mcp.json"));
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Lets the player read video and audio in parts. Only the editor window may.
        .register_asynchronous_uri_scheme_protocol("media", |context, request, responder| {
            let app = context.app_handle().clone();
            let allowed = context.webview_label() == "main";
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(if allowed {
                    app.state::<Media>().answer(&request)
                } else {
                    media::refuse()
                });
            });
        })
        .setup(|app| {
            let access = Access::load(app.path().app_data_dir()?.join("recent.json"));
            let launch = launch_path();
            if let Some(path) = &launch {
                access.grant(path);
            }
            app.manage(access);
            let recovery = Recovery::start(app.path().app_data_dir()?.join("recovery")).ok();
            let folder = recovery.as_ref().map_or_else(
                || std::env::temp_dir().join(format!("planaslyde-{}.media", std::process::id())),
                Recovery::media_folder,
            );
            app.manage(Media::new(folder));
            app.manage(versions::Versions::new(app.path().app_data_dir()?.join("versions")));
            app.manage(media::Picked::default());
            app.manage(RecoveryState(recovery));
            app.manage(mcp::Mcp::new(
                app.path().app_data_dir()?.join("mcp.json"),
                app.handle().clone(),
            ));
            app.manage(live::Live::new(
                app.path().app_data_dir()?.join("live.json"),
                app.handle().clone(),
            ));
            app.manage(export::Export::default());
            app.manage(updates::Updates::default());
            app.manage(presenter::Presenter::default());
            app.manage(LaunchFile(launch.map(|p| p.to_string_lossy().into_owned())));
            // Built here because the configuration cannot allow the paste command of the menu.
            let window = app.config().app.windows.first().ok_or("no window configured")?.clone();
            WebviewWindowBuilder::from_config(app.handle(), &window)?
                .enable_clipboard_access()
                .build()?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // The app ends with its main window.
            if window.label() == "main" && matches!(event, WindowEvent::Destroyed) {
                presenter::close(window.app_handle());
                if let Ok(recovery) = window.state::<RecoveryState>().get() {
                    recovery.clear_media();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::launch_file,
            commands::pick_project,
            commands::pick_save_path,
            commands::read_project,
            commands::parse_project,
            commands::write_project,
            commands::list_versions,
            commands::read_version,
            commands::keep_version,
            commands::clear_versions,
            commands::open_url,
            commands::list_recent,
            commands::remove_recent,
            commands::recent_thumbnail,
            commands::store_recovery,
            commands::clear_recovery,
            commands::find_recovery,
            commands::read_recovery,
            commands::discard_recovery,
            commands::pick_media,
            commands::read_picked,
            commands::take_picked,
            commands::begin_media,
            commands::write_media,
            commands::finish_media,
            commands::cancel_media,
            export::pick_export,
            export::write_export,
            export::write_presentation,
            commands::read_presentation,
            commands::parse_presentation,
            export::finish_export,
            fonts::list_fonts,
            fonts::font_file,
            presenter::open_presenter,
            presenter::swap_displays,
            presenter::close_presenter,
            mcp::mcp_status,
            mcp::mcp_ready,
            mcp::mcp_configure,
            mcp::mcp_add_client,
            mcp::mcp_rotate_token,
            mcp::mcp_remove_client,
            mcp::mcp_set_permissions,
            mcp::mcp_reply,
            updates::updates_supported,
            updates::find_update,
            updates::install_update,
            mcp::mcp_test,
            mcp::mcp_setup,
            mcp::mcp_install,
            live::live_ready,
            live::live_status,
            live::live_configure,
            live::live_create_key,
            live::live_picture,
            live::live_document,
            live::live_cue,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start PlanaSlyde");
}
