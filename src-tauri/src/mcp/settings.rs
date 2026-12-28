//! Stored configuration: which programs may connect, and what each may do.
//! Tokens are shown once and stored only as hashes.

use std::collections::BTreeMap;
use std::path::Path;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::error::{Error, Result};

pub const DEFAULT_PORT: u16 = 6240;
const MAX_CLIENTS: usize = 32;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Permission {
    Read,
    Preview,
    Slides,
    Objects,
    Flow,
    Assets,
    DeleteObjects,
    DeleteSlides,
    Project,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Level {
    Allow,
    Ask,
    Deny,
}

pub type Permissions = BTreeMap<Permission, Level>;

fn default_permissions() -> Permissions {
    use Permission::*;
    [
        (Read, Level::Allow),
        (Preview, Level::Allow),
        (Slides, Level::Allow),
        (Objects, Level::Allow),
        (Flow, Level::Allow),
        (Assets, Level::Allow),
        (DeleteObjects, Level::Ask),
        (DeleteSlides, Level::Ask),
        (Project, Level::Ask),
    ]
    .into()
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Client {
    pub id: String,
    pub name: String,
    token_hash: String,
    pub permissions: Permissions,
}

impl Client {
    /// Anything that is not listed is denied.
    pub fn level(&self, permission: Permission) -> Level {
        self.permissions.get(&permission).copied().unwrap_or(Level::Deny)
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub enabled: bool,
    pub port: u16,
    pub clients: Vec<Client>,
}

impl Default for Settings {
    fn default() -> Self {
        Self { enabled: false, port: DEFAULT_PORT, clients: Vec::new() }
    }
}

fn random_hex<const N: usize>() -> Result<String> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).map_err(|_| Error::BadRequest)?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

fn hash(token: &str) -> String {
    Sha256::digest(token.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

impl Settings {
    /// A missing or damaged file means the safe state: switched off, nobody connected.
    pub fn load(path: &Path) -> Self {
        std::fs::read(path)
            .ok()
            .and_then(|data| serde_json::from_slice(&data).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, path: &Path) -> Result<()> {
        let folder = path.parent().ok_or(Error::BadRequest)?;
        std::fs::create_dir_all(folder)?;
        let temp = tempfile::NamedTempFile::new_in(folder)?;
        serde_json::to_writer(temp.as_file(), self).map_err(|_| Error::BadRequest)?;
        temp.persist(path).map_err(|e| Error::Io(e.error))?;
        Ok(())
    }

    /// Returns the id and the token, which cannot be read again.
    pub fn add_client(&mut self, name: &str) -> Result<(String, String)> {
        let name: String = name.trim().chars().filter(|c| !c.is_control()).take(60).collect();
        if name.is_empty() || self.clients.len() >= MAX_CLIENTS {
            return Err(Error::BadRequest);
        }
        let (id, token) = (random_hex::<8>()?, format!("plana_{}", random_hex::<32>()?));
        self.clients.push(Client {
            id: id.clone(),
            name,
            token_hash: hash(&token),
            permissions: default_permissions(),
        });
        Ok((id, token))
    }

    pub fn client_mut(&mut self, id: &str) -> Result<&mut Client> {
        self.clients.iter_mut().find(|c| c.id == id).ok_or(Error::BadRequest)
    }

    pub fn rotate(&mut self, id: &str) -> Result<String> {
        let token = format!("plana_{}", random_hex::<32>()?);
        self.client_mut(id)?.token_hash = hash(&token);
        Ok(token)
    }

    /// Comparing hashes keeps the timing independent of how much of a guess is right.
    pub fn authenticate(&self, token: &str) -> Option<&Client> {
        let hash = hash(token);
        self.clients.iter().find(|c| c.token_hash == hash)
    }
}
