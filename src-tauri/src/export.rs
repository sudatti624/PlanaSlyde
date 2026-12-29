//! Writes exported files. The web view only sends content: the place comes from
//! a native dialog and never leaves this module as something to write to.

use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use serde::Deserialize;
use tauri::ipc::Request;
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tempfile::NamedTempFile;

use crate::commands::{body, file_name};
use crate::container::{self, Project};
use crate::error::{Error, Result};
use crate::media::Media;
use crate::office;

#[derive(Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Pdf,
    Png,
    Mp4,
    Webm,
    Gif,
    /// Arrives as a whole, see `write_presentation`.
    Pptx,
    /// One picture per slide, in a new folder.
    Pngs,
}

enum Job {
    File { temp: NamedTempFile, path: PathBuf },
    Folder { path: PathBuf, title: String, files: Vec<PathBuf> },
}

/// At most one export runs at a time.
#[derive(Default)]
pub struct Export(Mutex<Option<Job>>);

/// The first of "name", "name (2)", ... that does not exist.
fn unused(folder: &Path, name: &str, extension: &str) -> PathBuf {
    let candidate = |suffix: &str| folder.join(format!("{name}{suffix}{extension}"));
    let mut path = candidate("");
    let mut n = 2;
    while path.exists() {
        path = candidate(&format!(" ({n})"));
        n += 1;
    }
    path
}

impl Job {
    fn file(path: PathBuf) -> Result<Self> {
        let folder = path.parent().ok_or(Error::BadRequest)?;
        Ok(Self::File { temp: NamedTempFile::new_in(folder)?, path })
    }

    fn folder(parent: &Path, title: String) -> Result<Self> {
        let path = unused(parent, &title, "");
        std::fs::create_dir(&path)?;
        Ok(Self::Folder { path, title, files: Vec::new() })
    }

    fn path(&self) -> &Path {
        match self {
            Self::File { path, .. } | Self::Folder { path, .. } => path,
        }
    }

    /// Appends to the file, or adds one picture to the folder.
    fn write(&mut self, data: &[u8]) -> Result<()> {
        match self {
            Self::File { temp, .. } => temp.write_all(data)?,
            Self::Folder { path, title, files } => {
                let file = path.join(format!("{title} {:03}.png", files.len() + 1));
                files.push(file.clone());
                std::fs::write(file, data)?;
            }
        }
        Ok(())
    }

    /// Videos complete their beginning when the rest is known.
    fn write_at(&mut self, data: &[u8], position: u64) -> Result<()> {
        let Self::File { temp, .. } = self else { return Err(Error::BadRequest) };
        let length = temp.as_file().metadata()?.len();
        // Never leaves a gap.
        if position > length {
            return Err(Error::BadRequest);
        }
        temp.seek(SeekFrom::Start(position))?;
        Ok(temp.write_all(data)?)
    }

    fn write_presentation(&mut self, project: &Project, media: &Media) -> Result<()> {
        match self {
            Self::File { temp, .. } => office::write(temp.as_file_mut(), project, media),
            Self::Folder { .. } => Err(Error::BadRequest),
        }
    }

    fn finish(self, keep: bool) -> Result<()> {
        match self {
            Self::File { temp, path } if keep => {
                temp.as_file().sync_all()?;
                temp.persist(path).map_err(|e| Error::Io(e.error))?;
            }
            // Removes only what was written here, never anything else in the folder.
            Self::Folder { path, files, .. } if !keep => {
                for file in files {
                    let _ = std::fs::remove_file(file);
                }
                let _ = std::fs::remove_dir(path);
            }
            _ => {}
        }
        Ok(())
    }
}

impl Export {
    fn set(&self, job: Option<Job>) -> Option<Job> {
        std::mem::replace(&mut *self.0.lock().unwrap_or_else(PoisonError::into_inner), job)
    }

    fn write(&self, data: &[u8]) -> Result<()> {
        let mut job = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        job.as_mut().ok_or(Error::BadRequest)?.write(data)
    }
}

#[tauri::command(async)]
pub fn pick_export(
    app: AppHandle,
    window: WebviewWindow,
    export: State<'_, Export>,
    kind: Kind,
    suggested: String,
) -> Result<Option<String>> {
    let name = file_name(&suggested);
    let dialog = app.dialog().file().set_parent(&window);
    let job = if kind == Kind::Pngs {
        let Some(folder) = dialog.blocking_pick_folder() else { return Ok(None) };
        Job::folder(&folder.into_path().map_err(|_| Error::BadRequest)?, name)?
    } else {
        let extension = match kind {
            Kind::Pdf => "pdf",
            Kind::Mp4 => "mp4",
            Kind::Webm => "webm",
            Kind::Gif => "gif",
            Kind::Pptx => "pptx",
            Kind::Png | Kind::Pngs => "png",
        };
        let picked = dialog
            .add_filter(extension.to_uppercase(), &[extension])
            .set_file_name(format!("{name}.{extension}"))
            .blocking_save_file();
        let Some(picked) = picked else { return Ok(None) };
        Job::file(with_extension(picked.into_path().map_err(|_| Error::BadRequest)?, extension))?
    };
    let path = job.path().to_string_lossy().into_owned();
    if let Some(previous) = export.set(Some(job)) {
        previous.finish(false)?;
    }
    Ok(Some(path))
}

/// The dialog has only asked about replacing the name it knows. One that is
/// completed here must not replace anything.
fn with_extension(path: PathBuf, extension: &str) -> PathBuf {
    if path.extension().is_some_and(|e| e.eq_ignore_ascii_case(extension)) {
        return path;
    }
    let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    unused(path.parent().unwrap_or(Path::new("")), &name, &format!(".{extension}"))
}

#[tauri::command(async)]
pub fn write_export(export: State<'_, Export>, request: Request<'_>) -> Result<()> {
    let data = body(&request)?;
    let Some(position) = request.headers().get("position") else { return export.write(data) };
    let position = position.to_str().ok().and_then(|p| p.parse().ok()).ok_or(Error::BadRequest)?;
    let mut job = export.0.lock().unwrap_or_else(PoisonError::into_inner);
    job.as_mut().ok_or(Error::BadRequest)?.write_at(data, position)
}

/// Receives the parts of a PowerPoint file. Video and audio come from the store.
#[tauri::command(async)]
pub fn write_presentation(
    export: State<'_, Export>,
    media: State<'_, Media>,
    request: Request<'_>,
) -> Result<()> {
    let (_, project) = container::decode_frame(body(&request)?)?;
    let mut job = export.0.lock().unwrap_or_else(PoisonError::into_inner);
    job.as_mut().ok_or(Error::BadRequest)?.write_presentation(&project, &media)
}

#[tauri::command(async)]
pub fn finish_export(export: State<'_, Export>, keep: bool) -> Result<()> {
    export.set(None).map_or(Ok(()), |job| job.finish(keep))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_appears_only_when_it_is_complete() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.pdf");
        std::fs::write(&path, "old").unwrap();
        let mut job = Job::file(path.clone()).unwrap();
        job.write(b"new ").unwrap();
        job.finish(false).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"old");
        let mut job = Job::file(path.clone()).unwrap();
        job.write(b"new ").unwrap();
        job.write(b"file").unwrap();
        job.finish(true).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"new file");
        let mut job = Job::file(path.clone()).unwrap();
        job.write_at(b"abcd", 0).unwrap();
        job.write_at(b"efgh", 4).unwrap();
        job.write_at(b"XY", 1).unwrap();
        assert!(job.write_at(b"x", 9).is_err());
        job.finish(true).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"aXYdefgh");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn pictures_get_a_folder_of_their_own() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("題")).unwrap();
        let mut job = Job::folder(dir.path(), "題".into()).unwrap();
        job.write(b"1").unwrap();
        job.write(b"2").unwrap();
        let path = job.path().to_owned();
        assert!(path.ends_with("題 (2)"));
        job.finish(true).unwrap();
        assert_eq!(std::fs::read(path.join("題 002.png")).unwrap(), b"2");

        let mut job = Job::folder(dir.path(), "題".into()).unwrap();
        job.write(b"1").unwrap();
        let path = job.path().to_owned();
        std::fs::write(path.join("other.txt"), "keep").unwrap();
        job.finish(false).unwrap();
        assert_eq!(std::fs::read_dir(&path).unwrap().count(), 1);
    }

    #[test]
    fn a_completed_name_replaces_nothing() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.pdf"), "old").unwrap();
        assert!(with_extension(dir.path().join("a"), "pdf").ends_with("a (2).pdf"));
        assert!(with_extension(dir.path().join("a.PDF"), "pdf").ends_with("a.PDF"));
        assert!(with_extension(dir.path().join("v1.2"), "pdf").ends_with("v1.2.pdf"));
    }
}
