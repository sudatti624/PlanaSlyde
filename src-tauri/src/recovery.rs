//! Snapshots of unsaved work. Every running app owns one snapshot and holds a
//! lock on it. A snapshot whose lock is free belongs to an app that crashed.

use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::container::{self, LIMITS, Project};
use crate::error::{Error, Result};
use crate::media::Media;

pub struct Recovery {
    folder: PathBuf,
    id: String,
    /// Serializes snapshot writes. The file stays locked until the process ends.
    lock: Mutex<File>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub id: String,
    /// The project the snapshot belongs to. None if it was never saved.
    pub path: Option<String>,
    /// Milliseconds since the Unix epoch.
    pub saved_at: u64,
}

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

fn remove(path: &Path) -> Result<()> {
    match std::fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

fn remove_folder(path: &Path) -> Result<()> {
    match std::fs::remove_dir_all(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

impl Recovery {
    pub fn start(folder: PathBuf) -> Result<Self> {
        std::fs::create_dir_all(&folder)?;
        let id = format!("{}-{}", now(), std::process::id());
        Self::with_id(folder, id)
    }

    fn with_id(folder: PathBuf, id: String) -> Result<Self> {
        let lock = File::create(folder.join(format!("{id}.lock")))?;
        lock.try_lock().map_err(|e| Error::Io(e.into()))?;
        Ok(Self { folder, id, lock: Mutex::new(lock) })
    }

    fn file(&self, id: &str, extension: &str) -> Result<PathBuf> {
        if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit() || b == b'-') {
            return Err(Error::BadRequest);
        }
        Ok(self.folder.join(format!("{id}.{extension}")))
    }

    pub fn store(&self, path: Option<String>, project: &Project, media: &Media) -> Result<()> {
        let _guard = self.lock.lock().unwrap_or_else(PoisonError::into_inner);
        let snapshot = Snapshot { id: self.id.clone(), path, saved_at: now() };
        let info = serde_json::to_vec(&snapshot).map_err(|_| Error::BadRequest)?;
        // Video and audio stay where they are, see `media_folder`. Copying them every few seconds
        // would be far too much.
        let light = Project { entries: project.entries.clone(), media: Default::default() };
        container::write_file(&self.file(&self.id, "plana")?, &light, &LIMITS, media)?;
        std::fs::write(self.file(&self.id, "json")?, info)?;
        Ok(())
    }

    /// Where this app keeps video and audio. It outlives a crash, together with the snapshot.
    pub fn media_folder(&self) -> PathBuf {
        self.folder.join(format!("{}.media", self.id))
    }

    /// Before the app ends. The files are still needed when work was left behind.
    pub fn clear_media(&self) {
        if self.file(&self.id, "json").is_ok_and(|p| !p.exists()) {
            let _ = remove_folder(&self.media_folder());
        }
    }

    pub fn clear(&self) -> Result<()> {
        let _guard = self.lock.lock().unwrap_or_else(PoisonError::into_inner);
        self.remove_files(&self.id)
    }

    fn remove_files(&self, id: &str) -> Result<()> {
        remove(&self.file(id, "json")?)?;
        remove(&self.file(id, "plana")?)
    }

    fn is_abandoned(&self, id: &str) -> bool {
        id != self.id
            && self
                .file(id, "lock")
                .is_ok_and(|p| File::open(p).map_or(true, |f| f.try_lock().is_ok()))
    }

    /// The most recent snapshot left behind by an app that is no longer running.
    pub fn find(&self) -> Result<Option<Snapshot>> {
        let mut newest: Option<Snapshot> = None;
        for entry in std::fs::read_dir(&self.folder)? {
            let path = entry?.path();
            let Some(id) = path.file_stem().and_then(|s| s.to_str()) else { continue };
            if path.extension().is_none_or(|e| e != "lock") || !self.is_abandoned(id) {
                continue;
            }
            let snapshot = std::fs::read(self.file(id, "json")?)
                .ok()
                .and_then(|data| serde_json::from_slice::<Snapshot>(&data).ok())
                .filter(|s| s.id == id && self.file(id, "plana").is_ok_and(|p| p.is_file()));
            match snapshot {
                Some(s) if newest.as_ref().is_none_or(|n| n.saved_at < s.saved_at) => {
                    newest = Some(s)
                }
                Some(_) => {}
                // Left by an app that ended normally.
                None => {
                    remove_folder(&self.file(id, "media")?)?;
                    remove(&path)?;
                }
            }
        }
        Ok(newest)
    }

    pub fn read(&self, id: &str, media: &Media) -> Result<(Snapshot, Project)> {
        if !self.is_abandoned(id) {
            return Err(Error::AccessDenied);
        }
        let info = std::fs::read(self.file(id, "json")?)?;
        let snapshot = serde_json::from_slice(&info).map_err(|_| Error::BadRequest)?;
        let mut project = container::read_file(&self.file(id, "plana")?, &LIMITS, None)?;
        let names = media.adopt(&self.file(id, "media")?)?;
        project.media = names.into_iter().map(|n| format!("assets/media/{n}")).collect();
        Ok((snapshot, project))
    }

    pub fn discard(&self, id: &str) -> Result<()> {
        if !self.is_abandoned(id) {
            return Err(Error::AccessDenied);
        }
        self.remove_files(id)?;
        remove_folder(&self.file(id, "media")?)?;
        remove(&self.file(id, "lock")?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entries(text: &str) -> Project {
        let entries = [("document.json".into(), text.as_bytes().to_vec())].into();
        Project { entries, media: Default::default() }
    }

    #[test]
    fn finds_only_snapshots_of_ended_apps() {
        let dir = tempfile::tempdir().unwrap();
        let start = |id: &str| Recovery::with_id(dir.path().into(), id.into()).unwrap();
        let crashed = start("1-1");
        let media = Media::new(crashed.media_folder());
        media.begin().unwrap();
        media.write(b"film").unwrap();
        let name = format!("assets/media/{}.mp4", media.finish("mp4").unwrap());
        let mut work = entries("a");
        work.media.insert(name);
        crashed.store(Some("C:/a.plana".into()), &work, &media).unwrap();
        crashed.clear_media();
        let current = start("2-2");
        let own = Media::new(current.media_folder());
        current.store(None, &entries("b"), &own).unwrap();
        assert_eq!(current.find().unwrap(), None, "the first app is still running");
        assert!(current.read("1-1", &own).is_err());
        assert!(current.discard("1-1").is_err());

        drop(crashed);
        let found = current.find().unwrap().unwrap();
        assert_eq!((found.id.as_str(), found.path.as_deref()), ("1-1", Some("C:/a.plana")));
        assert_eq!(current.read("1-1", &own).unwrap().1, work);
        current.discard("1-1").unwrap();
        assert_eq!(current.find().unwrap(), None);
        current.clear().unwrap();
        current.clear().unwrap();
        current.clear_media();
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1, "only the own lock remains");
    }

    #[test]
    fn cleans_up_after_apps_that_ended_normally_and_rejects_paths() {
        let dir = tempfile::tempdir().unwrap();
        let ended = Recovery::with_id(dir.path().into(), "1-1".into()).unwrap();
        Media::new(ended.media_folder()).temporary().unwrap().keep().unwrap();
        drop(ended);
        let current = Recovery::with_id(dir.path().into(), "2-2".into()).unwrap();
        let own = Media::new(current.media_folder());
        assert_eq!(current.find().unwrap(), None);
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
        for id in ["", "../1-1", "a", "1/2"] {
            assert!(current.read(id, &own).is_err());
            assert!(current.discard(id).is_err());
        }
    }
}
