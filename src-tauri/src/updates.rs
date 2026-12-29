//! Newer versions from the releases of the project. Nothing is asked for on its own:
//! the interface decides when to look. Only files signed with the project's key are installed.

use std::sync::Mutex;

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::error::{Error, Result};

/// The version that was found last.
#[derive(Default)]
pub struct Updates(Mutex<Option<Update>>);

#[derive(Serialize)]
pub struct Found {
    version: String,
    notes: String,
}

fn failed(e: tauri_plugin_updater::Error) -> Error {
    Error::Io(std::io::Error::other(e))
}

/// False for builds without the public key, which could not check anything.
#[tauri::command]
pub fn updates_supported(app: AppHandle) -> bool {
    let key = |config: &serde_json::Value| Some(!config.get("pubkey")?.as_str()?.is_empty());
    app.config().plugins.0.get("updater").and_then(key).unwrap_or(false)
}

#[tauri::command]
pub async fn find_update(app: AppHandle, updates: State<'_, Updates>) -> Result<Option<Found>> {
    let update = app.updater().map_err(failed)?.check().await.map_err(failed)?;
    let found = update.as_ref().map(|u| Found {
        version: u.version.clone(),
        notes: u.body.as_deref().unwrap_or_default().chars().take(4000).collect(),
    });
    *updates.0.lock().unwrap_or_else(|e| e.into_inner()) = update;
    Ok(found)
}

/// Ends the app and starts the new version when it succeeds.
#[tauri::command]
pub async fn install_update(updates: State<'_, Updates>, progress: Channel<f64>) -> Result<()> {
    let update = updates.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let update = update.ok_or(Error::BadRequest)?;
    let mut done = 0;
    let report = |size: usize, total: Option<u64>| {
        done += size;
        if let Some(total) = total.filter(|t| *t > 0) {
            // A closed window does not matter here.
            let _ = progress.send(done as f64 / total as f64);
        }
    };
    // Checks the signature as well.
    let bytes = update.download(report, || ()).await.map_err(failed)?;
    update.install(bytes).map_err(failed)
}
