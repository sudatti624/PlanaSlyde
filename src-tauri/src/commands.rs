use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder, FilePath};

use crate::access::{Access, RecentProject};
use crate::container::{self, LIMITS};
use crate::error::{Error, Result};
use crate::recovery::{Recovery, Snapshot};

/// The project passed on the command line, e.g. by double-clicking a file.
pub struct LaunchFile(pub Option<String>);

fn dialog(app: &AppHandle, window: &WebviewWindow) -> FileDialogBuilder<tauri::Wry> {
    app.dialog().file().set_parent(window).add_filter("PlanaSlyde", &["plana"])
}

fn granted(access: &Access, picked: Option<FilePath>) -> Result<Option<String>> {
    let Some(picked) = picked else { return Ok(None) };
    let mut path = picked.into_path().map_err(|_| Error::BadRequest)?;
    if !crate::access::is_project(&path) {
        path.as_mut_os_string().push(".plana");
    }
    access.grant(&path);
    Ok(Some(path.to_string_lossy().into_owned()))
}

pub fn body<'a>(request: &'a Request<'_>) -> Result<&'a [u8]> {
    match request.body() {
        InvokeBody::Raw(data) => Ok(data),
        InvokeBody::Json(_) => Err(Error::BadRequest),
    }
}

/// Makes a title usable as the name of a file or folder.
pub fn file_name(title: &str) -> String {
    let name: String = title
        .chars()
        .map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { '_' } else { c })
        .take(120)
        .collect();
    // Windows ignores dots and spaces at the end.
    let name = name.trim().trim_end_matches(['.', ' ']);
    if name.is_empty() { "PlanaSlyde".into() } else { name.into() }
}

#[tauri::command]
pub fn launch_file(file: State<'_, LaunchFile>) -> Option<String> {
    file.0.clone()
}

#[tauri::command(async)]
pub fn pick_project(
    app: AppHandle,
    window: WebviewWindow,
    access: State<'_, Access>,
) -> Result<Option<String>> {
    granted(&access, dialog(&app, &window).blocking_pick_file())
}

#[tauri::command(async)]
pub fn pick_save_path(
    app: AppHandle,
    window: WebviewWindow,
    access: State<'_, Access>,
    suggested: String,
) -> Result<Option<String>> {
    let name = file_name(&suggested);
    granted(
        &access,
        dialog(&app, &window).set_file_name(format!("{name}.plana")).blocking_save_file(),
    )
}

#[tauri::command(async)]
pub fn read_project(access: State<'_, Access>, path: String) -> Result<Response> {
    let path = access.check(&path)?;
    let entries = container::read_file(&path, &LIMITS)?;
    access.grant(&path);
    // Failing to update the recent list must not prevent opening the project.
    let _ = access.remember(&path);
    container::encode_frame(&entries).map(Response::new)
}

/// Reads a project from bytes, for files dropped onto the window.
#[tauri::command(async)]
pub fn parse_project(request: Request<'_>) -> Result<Response> {
    container::encode_frame(&container::read_bytes(body(&request)?)?).map(Response::new)
}

#[tauri::command(async)]
pub fn write_project(access: State<'_, Access>, request: Request<'_>) -> Result<()> {
    let (path, entries) = container::decode_frame(body(&request)?)?;
    let path = access.check(&path.ok_or(Error::BadRequest)?)?;
    container::write_file(&path, &entries, &LIMITS)?;
    let _ = access.remember(&path);
    Ok(())
}

#[tauri::command]
pub fn list_recent(access: State<'_, Access>) -> Vec<RecentProject> {
    access.recent()
}

#[tauri::command(async)]
pub fn remove_recent(access: State<'_, Access>, path: String) -> Result<()> {
    access.forget(&path)
}

#[tauri::command(async)]
pub fn recent_thumbnail(access: State<'_, Access>, path: String) -> Result<Response> {
    container::read_thumbnail(&access.check(&path)?).map(Response::new)
}

/// Absent when the app data folder is not writable. Editing works without it.
pub struct RecoveryState(pub Option<Recovery>);

impl RecoveryState {
    fn get(&self) -> Result<&Recovery> {
        self.0.as_ref().ok_or(Error::AccessDenied)
    }
}

#[tauri::command(async)]
pub fn store_recovery(
    access: State<'_, Access>,
    recovery: State<'_, RecoveryState>,
    request: Request<'_>,
) -> Result<()> {
    let (path, entries) = container::decode_frame(body(&request)?)?;
    if let Some(path) = &path {
        access.check(path)?;
    }
    recovery.get()?.store(path, &entries)
}

#[tauri::command(async)]
pub fn clear_recovery(recovery: State<'_, RecoveryState>) -> Result<()> {
    recovery.get()?.clear()
}

#[tauri::command(async)]
pub fn find_recovery(recovery: State<'_, RecoveryState>) -> Result<Option<Snapshot>> {
    recovery.get()?.find()
}

#[tauri::command(async)]
pub fn read_recovery(
    access: State<'_, Access>,
    recovery: State<'_, RecoveryState>,
    id: String,
) -> Result<Response> {
    let (snapshot, entries) = recovery.get()?.read(&id)?;
    if let Some(path) = snapshot.path {
        access.grant(path.as_ref());
    }
    container::encode_frame(&entries).map(Response::new)
}

#[tauri::command(async)]
pub fn discard_recovery(recovery: State<'_, RecoveryState>, id: String) -> Result<()> {
    recovery.get()?.discard(&id)
}
