//! Decides which paths the web view may use. A path becomes available only when
//! the user picked it in a native dialog, passed it on the command line, or
//! opened it before (recent list).

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};

const MAX_RECENT: usize = 24;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentProject {
    pub path: String,
    pub title: String,
    /// Milliseconds since the Unix epoch.
    pub opened_at: u64,
}

pub struct Access {
    store: PathBuf,
    state: Mutex<State>,
}

struct State {
    granted: HashSet<PathBuf>,
    recent: Vec<RecentProject>,
}

pub fn is_project(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("plana"))
}

/// PowerPoint files are only read, never written to by their path.
pub fn is_presentation(path: &Path) -> bool {
    path.extension()
        .is_some_and(|e| ["pptx", "ppsx", "potx"].iter().any(|p| e.eq_ignore_ascii_case(p)))
}

impl Access {
    /// A missing or damaged list is treated as empty: it is only a convenience.
    pub fn load(store: PathBuf) -> Self {
        let recent = std::fs::read(&store)
            .ok()
            .and_then(|data| serde_json::from_slice(&data).ok())
            .unwrap_or_default();
        Self { store, state: Mutex::new(State { granted: HashSet::new(), recent }) }
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn grant(&self, path: &Path) {
        self.state().granted.insert(path.to_owned());
    }

    pub fn check(&self, path: &str) -> Result<PathBuf> {
        let path = PathBuf::from(path);
        let state = self.state();
        let known = state.granted.contains(&path)
            || state.recent.iter().any(|r| Path::new(&r.path) == path);
        if known && is_project(&path) { Ok(path) } else { Err(Error::AccessDenied) }
    }

    /// Only files that were chosen in this session.
    pub fn check_presentation(&self, path: &str) -> Result<PathBuf> {
        let path = PathBuf::from(path);
        let known = self.state().granted.contains(&path);
        if known && is_presentation(&path) { Ok(path) } else { Err(Error::AccessDenied) }
    }

    pub fn recent(&self) -> Vec<RecentProject> {
        self.state().recent.clone()
    }

    pub fn remember(&self, path: &Path) -> Result<()> {
        let opened_at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX));
        let entry = RecentProject {
            path: path.to_string_lossy().into_owned(),
            title: path.file_stem().unwrap_or_default().to_string_lossy().into_owned(),
            opened_at,
        };
        let mut state = self.state();
        state.recent.retain(|r| r.path != entry.path);
        state.recent.insert(0, entry);
        state.recent.truncate(MAX_RECENT);
        self.save(&state.recent)
    }

    pub fn forget(&self, path: &str) -> Result<()> {
        let mut state = self.state();
        state.recent.retain(|r| r.path != path);
        self.save(&state.recent)
    }

    fn save(&self, recent: &[RecentProject]) -> Result<()> {
        let folder = self.store.parent().ok_or(Error::BadRequest)?;
        std::fs::create_dir_all(folder)?;
        let temp = tempfile::NamedTempFile::new_in(folder)?;
        serde_json::to_writer(temp.as_file(), recent).map_err(|_| Error::BadRequest)?;
        temp.persist(&self.store).map_err(|e| Error::Io(e.error))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_granted_project_paths_are_accessible() {
        let dir = tempfile::tempdir().unwrap();
        let access = Access::load(dir.path().join("recent.json"));
        assert!(access.check("C:/a.plana").is_err());
        access.grant(Path::new("C:/a.plana"));
        access.grant(Path::new("C:/a.txt"));
        assert!(access.check("C:/a.plana").is_ok());
        assert!(access.check("C:/a.txt").is_err());
        assert!(access.check("C:/x/../a.plana").is_err());
        access.grant(Path::new("C:/a.PPTX"));
        assert!(access.check("C:/a.PPTX").is_err());
        assert!(access.check_presentation("C:/a.PPTX").is_ok());
        assert!(access.check_presentation("C:/b.pptx").is_err());
        assert!(access.check_presentation("C:/a.plana").is_err());
    }

    #[test]
    fn recent_projects_persist_without_duplicates() {
        let dir = tempfile::tempdir().unwrap();
        let store = dir.path().join("nested/recent.json");
        let access = Access::load(store.clone());
        for name in ["a", "b", "a"] {
            access.remember(Path::new(&format!("C:/{name}.plana"))).unwrap();
        }
        let access = Access::load(store.clone());
        assert_eq!(
            access.recent().iter().map(|r| r.title.as_str()).collect::<Vec<_>>(),
            ["a", "b"]
        );
        assert!(access.check("C:/b.plana").is_ok());
        access.forget("C:/b.plana").unwrap();
        assert!(access.check("C:/b.plana").is_err());
        std::fs::write(&store, "broken").unwrap();
        assert!(Access::load(store).recent().is_empty());
    }
}
