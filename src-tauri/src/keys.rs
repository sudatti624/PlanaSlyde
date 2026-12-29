//! Random keys for connections. They are shown once and stored only as hashes.

use sha2::{Digest, Sha256};

use crate::error::{Error, Result};

pub fn random_hex<const N: usize>() -> Result<String> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).map_err(|_| Error::BadRequest)?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Comparing hashes keeps the timing independent of how much of a guess is right.
pub fn hash(key: &str) -> String {
    Sha256::digest(key.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

/// Writes settings completely or not at all.
pub fn save(settings: &impl serde::Serialize, path: &std::path::Path) -> Result<()> {
    let folder = path.parent().ok_or(Error::BadRequest)?;
    std::fs::create_dir_all(folder)?;
    let temp = tempfile::NamedTempFile::new_in(folder)?;
    serde_json::to_writer(temp.as_file(), settings).map_err(|_| Error::BadRequest)?;
    temp.persist(path).map_err(|e| Error::Io(e.error))?;
    Ok(())
}
