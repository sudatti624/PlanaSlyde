use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder, FilePath};

use crate::access::{Access, RecentProject, is_presentation, is_project};
use crate::container::{self, LIMITS};
use crate::error::{Error, Result};
use crate::media::{Media, Picked, PickedFile};
use crate::office;
use crate::recovery::{Recovery, Snapshot};
use crate::versions::{Version, Versions};

/// The project passed on the command line, e.g. by double-clicking a file.
pub struct LaunchFile(pub Option<String>);

fn dialog(app: &AppHandle, window: &WebviewWindow) -> FileDialogBuilder<tauri::Wry> {
    app.dialog().file().set_parent(window).add_filter("PlanaSlyde", &["plana"])
}

fn granted(access: &Access, picked: Option<FilePath>) -> Result<Option<String>> {
    let Some(picked) = picked else { return Ok(None) };
    let mut path = picked.into_path().map_err(|_| Error::BadRequest)?;
    if !is_project(&path) && !is_presentation(&path) {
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
    let dialog = app.dialog().file().set_parent(&window);
    let picked = dialog
        .add_filter("PlanaSlyde, PowerPoint", &["plana", "pptx", "ppsx", "potx"])
        .blocking_pick_file();
    granted(&access, picked)
}

#[tauri::command(async)]
pub fn pick_save_path(
    app: AppHandle,
    window: WebviewWindow,
    access: State<'_, Access>,
    suggested: String,
) -> Result<Option<String>> {
    let name = file_name(&suggested);
    let picked = dialog(&app, &window).set_file_name(format!("{name}.plana")).blocking_save_file();
    // A project never takes the place of a PowerPoint file.
    let path = |p: FilePath| p.into_path().map_err(|_| Error::BadRequest);
    let Some(mut path) = picked.map(path).transpose()? else { return Ok(None) };
    if is_presentation(&path) {
        path.set_extension("plana");
    }
    granted(&access, Some(path.into()))
}

#[tauri::command(async)]
pub fn read_project(
    access: State<'_, Access>,
    media: State<'_, Media>,
    path: String,
) -> Result<Response> {
    let path = access.check(&path)?;
    let project = container::read_file(&path, &LIMITS, Some(&media))?;
    access.grant(&path);
    // Failing to update the recent list must not prevent opening the project.
    let _ = access.remember(&path);
    container::encode_frame(&project).map(Response::new)
}

/// Reads a project from bytes, for files dropped onto the window.
#[tauri::command(async)]
pub fn parse_project(media: State<'_, Media>, request: Request<'_>) -> Result<Response> {
    let project = container::read_bytes(body(&request)?, Some(&media))?;
    container::encode_frame(&project).map(Response::new)
}

/// Reads the parts of a PowerPoint file.
#[tauri::command(async)]
pub fn read_presentation(
    access: State<'_, Access>,
    media: State<'_, Media>,
    path: String,
) -> Result<Response> {
    let project = office::read_file(&access.check_presentation(&path)?, &media)?;
    container::encode_frame(&project).map(Response::new)
}

#[tauri::command(async)]
pub fn parse_presentation(media: State<'_, Media>, request: Request<'_>) -> Result<Response> {
    let project = office::read_bytes(body(&request)?, &media)?;
    container::encode_frame(&project).map(Response::new)
}

#[tauri::command(async)]
pub fn write_project(
    access: State<'_, Access>,
    media: State<'_, Media>,
    versions: State<'_, Versions>,
    request: Request<'_>,
) -> Result<()> {
    let (path, project) = container::decode_frame(body(&request)?)?;
    let path = access.check(&path.ok_or(Error::BadRequest)?)?;
    // Saving matters more than the copy.
    if let Err(e) = versions.keep(&path, false) {
        eprintln!("No version was kept: {e}");
    }
    container::write_file(&path, &project, &LIMITS, &media)?;
    let _ = access.remember(&path);
    Ok(())
}

#[tauri::command(async)]
pub fn list_versions(
    access: State<'_, Access>,
    versions: State<'_, Versions>,
    path: String,
) -> Result<Vec<Version>> {
    versions.list(&access.check(&path)?)
}

#[tauri::command(async)]
pub fn read_version(
    access: State<'_, Access>,
    versions: State<'_, Versions>,
    media: State<'_, Media>,
    path: String,
    id: u64,
) -> Result<Response> {
    let file = versions.file(&access.check(&path)?, id);
    let project = container::read_file(&file, &LIMITS, Some(&media))?;
    container::encode_frame(&project).map(Response::new)
}

#[tauri::command(async)]
pub fn keep_version(
    access: State<'_, Access>,
    versions: State<'_, Versions>,
    path: String,
) -> Result<()> {
    versions.keep(&access.check(&path)?, true)
}

#[tauri::command(async)]
pub fn clear_versions(
    access: State<'_, Access>,
    versions: State<'_, Versions>,
    path: String,
) -> Result<()> {
    versions.clear(&access.check(&path)?)
}

/// Links come from files of other people, so only pages and mail may be opened.
fn is_link(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    url.len() <= 2000
        && !url.chars().any(|c| c.is_whitespace() || c.is_control() || c == '"')
        && ["https://", "http://", "mailto:"].iter().any(|s| lower.starts_with(s))
}

#[tauri::command(async)]
pub fn open_url(url: String) -> Result<()> {
    if !is_link(&url) {
        return Err(Error::BadRequest);
    }
    tauri_plugin_opener::open_url(url, None::<&str>)
        .map_err(|e| Error::Io(std::io::Error::other(e)))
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
    pub fn get(&self) -> Result<&Recovery> {
        self.0.as_ref().ok_or(Error::AccessDenied)
    }
}

#[tauri::command(async)]
pub fn store_recovery(
    access: State<'_, Access>,
    recovery: State<'_, RecoveryState>,
    media: State<'_, Media>,
    request: Request<'_>,
) -> Result<()> {
    let (path, project) = container::decode_frame(body(&request)?)?;
    if let Some(path) = &path {
        access.check(path)?;
    }
    recovery.get()?.store(path, &project, &media)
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
    media: State<'_, Media>,
    id: String,
) -> Result<Response> {
    let (snapshot, project) = recovery.get()?.read(&id, &media)?;
    if let Some(path) = snapshot.path {
        access.grant(path.as_ref());
    }
    container::encode_frame(&project).map(Response::new)
}

/// Lets the user choose pictures, video and audio. Empty when they cancel.
#[tauri::command(async)]
pub fn pick_media(
    app: AppHandle,
    window: WebviewWindow,
    picked: State<'_, Picked>,
    label: String,
    extensions: Vec<String>,
) -> Result<Vec<PickedFile>> {
    let extensions: Vec<&str> = extensions.iter().map(String::as_str).collect();
    let dialog = app.dialog().file().set_parent(&window).add_filter(label, &extensions);
    let files = dialog.blocking_pick_files().unwrap_or_default();
    let paths = files.into_iter().map(|f| f.into_path().map_err(|_| Error::BadRequest));
    picked.set(paths.collect::<Result<_>>()?)
}

#[tauri::command(async)]
pub fn read_picked(picked: State<'_, Picked>, index: usize) -> Result<Response> {
    picked.picture(index).map(Response::new)
}

/// Copies a chosen video or audio file. Returns its SHA-256.
#[tauri::command(async)]
pub fn take_picked(
    media: State<'_, Media>,
    picked: State<'_, Picked>,
    index: usize,
    extension: String,
) -> Result<String> {
    media.take(&picked.path(index)?, &extension)
}

/// Receives a video or audio file in parts, for files without a path.
#[tauri::command(async)]
pub fn begin_media(media: State<'_, Media>) -> Result<()> {
    media.begin()
}

#[tauri::command(async)]
pub fn write_media(media: State<'_, Media>, request: Request<'_>) -> Result<()> {
    media.write(body(&request)?)
}

/// Returns the SHA-256 of the file, which is its id.
#[tauri::command(async)]
pub fn finish_media(media: State<'_, Media>, extension: String) -> Result<String> {
    media.finish(&extension)
}

#[tauri::command(async)]
pub fn cancel_media(media: State<'_, Media>) {
    media.cancel();
}

#[tauri::command(async)]
pub fn discard_recovery(recovery: State<'_, RecoveryState>, id: String) -> Result<()> {
    recovery.get()?.discard(&id)
}

#[cfg(test)]
mod tests {
    use super::is_link;

    #[test]
    fn only_pages_and_mail_are_links() {
        for good in ["https://example.com/a?b=1", "HTTP://example.com", "mailto:a@example.com"] {
            assert!(is_link(good), "{good}");
        }
        for bad in
            ["file:///C:/a.exe", "C:\\a.exe", "ms-settings:", "https://a b", "https://a\" -x", ""]
        {
            assert!(!is_link(bad), "{bad}");
        }
    }
}
