//! Earlier states of saved projects. Before a file is replaced, the old one is
//! kept here, thinned out over time.

use std::path::{Path, PathBuf};

use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::error::{Error, Result};
use crate::recovery::now;

const MINUTE: u64 = 60_000;
const DAY: u64 = 24 * 60 * MINUTE;
/// Someone who saves every minute does not need every state.
const APART: u64 = 10 * MINUTE;
const RECENT: usize = 10;
const DAYS: usize = 20;
/// For one project. The newest one stays in any case.
const MAX_BYTES: u64 = 2 << 30;
/// Larger files are not copied when they cannot be linked, saving would take too long.
const MAX_COPY: u64 = 200 << 20;

pub struct Versions {
    folder: PathBuf,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Version {
    /// When this state was replaced, in milliseconds since the Unix epoch.
    pub id: u64,
    pub size: u64,
}

/// The newest ones, and the last of every day before. `all` begins with the newest.
fn worth_keeping(all: &[Version]) -> Vec<u64> {
    let mut kept: Vec<u64> = Vec::new();
    let mut days: Vec<u64> = Vec::new();
    let mut bytes = 0;
    for (i, v) in all.iter().enumerate() {
        let day = v.id / DAY;
        let new_day = !days.contains(&day);
        if (i >= RECENT && !(new_day && days.len() < DAYS)) || (i > 0 && bytes + v.size > MAX_BYTES)
        {
            continue;
        }
        if new_day {
            days.push(day);
        }
        bytes += v.size;
        kept.push(v.id);
    }
    kept
}

impl Versions {
    pub fn new(folder: PathBuf) -> Self {
        Self { folder }
    }

    /// Every project has a folder of its own. Windows does not tell capital letters apart.
    fn folder_of(&self, project: &Path) -> PathBuf {
        let name = project.to_string_lossy().to_lowercase();
        let hash = Sha256::digest(name.as_bytes());
        self.folder.join(hash.iter().take(16).map(|b| format!("{b:02x}")).collect::<String>())
    }

    pub fn file(&self, project: &Path, id: u64) -> PathBuf {
        self.folder_of(project).join(format!("{id}.plana"))
    }

    pub fn list(&self, project: &Path) -> Result<Vec<Version>> {
        let entries = match std::fs::read_dir(self.folder_of(project)) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            other => other?,
        };
        let mut all = Vec::new();
        for entry in entries {
            let entry = entry?;
            let path = entry.path();
            let id = path.file_stem().and_then(|s| s.to_str()).and_then(|s| s.parse().ok());
            if let (Some(id), Some("plana")) = (id, path.extension().and_then(|e| e.to_str())) {
                all.push(Version { id, size: entry.metadata()?.len() });
            }
        }
        all.sort_by_key(|v| std::cmp::Reverse(v.id));
        Ok(all)
    }

    /// Keeps the file as it is now. Without `always`, only when the last one is old enough.
    pub fn keep(&self, project: &Path, always: bool) -> Result<()> {
        self.keep_at(project, always, now())
    }

    fn keep_at(&self, project: &Path, always: bool, time: u64) -> Result<()> {
        if !project.is_file() {
            return Ok(());
        }
        let last = self.list(project)?.first().map_or(0, |v| v.id);
        if !always && time.saturating_sub(last) < APART {
            return Ok(());
        }
        std::fs::create_dir_all(self.folder_of(project))?;
        let target = self.file(project, time.max(last + 1));
        // Saving replaces the file instead of writing into it, so a link keeps the old content
        // and costs nothing. It only works on the same drive.
        if std::fs::hard_link(project, &target).is_err() {
            if project.metadata()?.len() > MAX_COPY {
                return Err(Error::LimitExceeded("size of a version"));
            }
            std::fs::copy(project, &target)?;
        }
        let all = self.list(project)?;
        let kept = worth_keeping(&all);
        for v in all.iter().filter(|v| !kept.contains(&v.id)) {
            std::fs::remove_file(self.file(project, v.id))?;
        }
        Ok(())
    }

    pub fn clear(&self, project: &Path) -> Result<()> {
        for v in self.list(project)? {
            std::fs::remove_file(self.file(project, v.id))?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, Versions, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("A.plana");
        let versions = Versions { folder: dir.path().join("versions") };
        (dir, versions, project)
    }

    /// As saving does it.
    fn replace(path: &Path, content: &str) {
        let temp = path.with_extension("tmp");
        std::fs::write(&temp, content).unwrap();
        std::fs::rename(temp, path).unwrap();
    }

    #[test]
    fn keeps_what_a_file_was_before() {
        let (_dir, versions, project) = setup();
        versions.keep_at(&project, false, DAY).unwrap();
        assert!(versions.list(&project).unwrap().is_empty());
        for (i, content) in ["one", "two", "three"].into_iter().enumerate() {
            versions.keep_at(&project, false, DAY + i as u64 * APART).unwrap();
            replace(&project, content);
        }
        // Too soon after the last one.
        versions.keep_at(&project, false, DAY + 2 * APART + 5).unwrap();
        let all = versions.list(&project).unwrap();
        assert_eq!(all.iter().map(|v| v.id).collect::<Vec<_>>(), [DAY + 2 * APART, DAY + APART]);
        let text = |id| std::fs::read_to_string(versions.file(&project, id)).unwrap();
        assert_eq!([text(all[0].id), text(all[1].id)], ["two", "one"]);
        versions.keep_at(&project, true, DAY + 2 * APART + 5).unwrap();
        assert_eq!(text(DAY + 2 * APART + 5), "three");
        versions.clear(&project).unwrap();
        assert!(versions.list(&project).unwrap().is_empty());
        assert!(project.is_file());
    }

    #[test]
    fn projects_do_not_mix() {
        let (dir, versions, project) = setup();
        let other = dir.path().join("B.plana");
        replace(&project, "a");
        versions.keep_at(&project, false, DAY).unwrap();
        assert!(versions.list(&other).unwrap().is_empty());
        assert_eq!(versions.list(&dir.path().join("a.PLANA")).unwrap().len(), 1);
    }

    #[test]
    fn thins_out() {
        let version = |id, size| Version { id, size };
        // Every hour for 40 days.
        let all: Vec<_> = (0..960).rev().map(|h| version(h * 60 * MINUTE + 1, 1)).collect();
        let kept = worth_keeping(&all);
        assert_eq!(kept[..RECENT], all[..RECENT].iter().map(|v| v.id).collect::<Vec<_>>());
        assert_eq!(kept.len(), RECENT + DAYS - 1);
        let heavy = [version(9, MAX_BYTES + 1), version(8, 5), version(7, 5)];
        assert_eq!(worth_keeping(&heavy), [9]);
    }
}
