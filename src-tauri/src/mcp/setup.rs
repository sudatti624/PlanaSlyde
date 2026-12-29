//! Adds PlanaSlyde to the settings file of an AI application, when the user asks
//! for it. Nothing else in the file changes, and the old one is kept next to it.

use std::io::Write;
use std::path::{Path, PathBuf};

use serde_json::{Map, Value, json};

use super::relay;
use crate::error::{Error, Result};

const MAX_SIZE: u64 = 4 << 20;

/// The applications whose files are plain JSON without comments.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Client {
    ClaudeDesktop,
    Cursor,
}

fn client(name: &str) -> Option<Client> {
    match name {
        "Claude Desktop" => Some(Client::ClaudeDesktop),
        "Cursor" => Some(Client::Cursor),
        _ => None,
    }
}

fn folder(client: Client) -> Option<PathBuf> {
    let var = |name| std::env::var_os(name).map(PathBuf::from);
    match client {
        Client::Cursor => Some(var("USERPROFILE")?.join(".cursor")).filter(|f| f.is_dir()),
        Client::ClaudeDesktop => {
            // From the store, the application sees a folder of its own instead of the usual one.
            let packages = var("LOCALAPPDATA").map(|f| f.join("Packages"));
            let stored = packages
                .and_then(|f| std::fs::read_dir(f).ok())
                .into_iter()
                .flatten()
                .flatten()
                .filter(|e| e.file_name().to_string_lossy().starts_with("Claude_"))
                .map(|e| e.path().join("LocalCache").join("Roaming").join("Claude"))
                .find(|f| f.is_dir());
            stored.or_else(|| Some(var("APPDATA")?.join("Claude")).filter(|f| f.is_dir()))
        }
    }
}

/// The file that would be changed. None when the application is not there or not supported.
pub fn file(name: &str) -> Option<PathBuf> {
    let client = client(name)?;
    let file = match client {
        Client::ClaudeDesktop => "claude_desktop_config.json",
        Client::Cursor => "mcp.json",
    };
    Some(folder(client)?.join(file))
}

fn entry(client: Client, exe: &str, port: u16, token: &str) -> Value {
    match client {
        Client::ClaudeDesktop => json!({
            "command": exe,
            "args": [relay::FLAG],
            "env": { "PLANASLYDE_TOKEN": token }
        }),
        Client::Cursor => json!({
            "url": format!("http://127.0.0.1:{port}/mcp"),
            "headers": { "Authorization": format!("Bearer {token}") }
        }),
    }
}

fn add(path: &Path, entry: Value) -> Result<()> {
    let old = match std::fs::metadata(path) {
        Ok(m) if m.len() > MAX_SIZE => return Err(Error::LimitExceeded("settings file")),
        Ok(_) => Some(std::fs::read(path)?),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(e.into()),
    };
    let unreadable = || Error::InvalidFile("the settings are not plain JSON".into());
    let mut settings = match &old {
        Some(data) if !data.trim_ascii().is_empty() => {
            // Some editors put a mark in front.
            let text = data.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(data);
            serde_json::from_slice::<Map<String, Value>>(text).map_err(|_| unreadable())?
        }
        _ => Map::new(),
    };
    settings
        .entry("mcpServers")
        .or_insert_with(|| json!({}))
        .as_object_mut()
        .ok_or_else(unreadable)?
        .insert("planaslyde".into(), entry);
    if let Some(old) = old {
        std::fs::write(path.with_extension("json.planaslyde-backup"), old)?;
    }
    let folder = path.parent().ok_or(Error::BadRequest)?;
    let mut temp = tempfile::Builder::new().prefix(".planaslyde-").tempfile_in(folder)?;
    serde_json::to_writer_pretty(&mut temp, &settings).map_err(|_| Error::BadRequest)?;
    temp.flush()?;
    temp.as_file().sync_all()?;
    temp.persist(path).map_err(|e| Error::Io(e.error))?;
    Ok(())
}

pub fn install(name: &str, port: u16, token: &str) -> Result<PathBuf> {
    let client = client(name).ok_or(Error::BadRequest)?;
    let path = file(name).ok_or(Error::AccessDenied)?;
    let exe = std::env::current_exe()?;
    add(&path, entry(client, &exe.to_string_lossy(), port, token))?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn changes_only_its_own_entry() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");
        let old = r#"{ "zoom": 1, "mcpServers": { "other": { "command": "x" }, "planaslyde": 1 }, "a": [1.5] }"#;
        std::fs::write(&path, old).unwrap();
        add(&path, entry(Client::Cursor, "", 7, "t")).unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        let new: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(new["mcpServers"]["other"], json!({ "command": "x" }));
        assert_eq!(new["mcpServers"]["planaslyde"]["url"], "http://127.0.0.1:7/mcp");
        assert_eq!((&new["zoom"], &new["a"]), (&json!(1), &json!([1.5])));
        // The order stays, so that people find their settings again.
        assert!(text.find("zoom") < text.find("mcpServers"));
        assert!(text.find("mcpServers") < text.find("\"a\""));
        let backup = path.with_extension("json.planaslyde-backup");
        assert_eq!(std::fs::read_to_string(backup).unwrap(), old);
    }

    #[test]
    fn creates_a_missing_file_and_leaves_unknown_ones_alone() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("new.json");
        add(&path, entry(Client::ClaudeDesktop, "C:\\p.exe", 7, "t")).unwrap();
        let new: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(new["mcpServers"]["planaslyde"]["args"], json!([relay::FLAG]));
        for bad in ["{ // comment\n }", "[]", r#"{ "mcpServers": [] }"#] {
            std::fs::write(&path, bad).unwrap();
            assert!(add(&path, json!({})).is_err());
            assert_eq!(std::fs::read_to_string(&path).unwrap(), bad);
        }
        assert!(install("Codex", 7, "t").is_err());
    }
}
