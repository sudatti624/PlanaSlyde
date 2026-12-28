//! The `.plana` container: a ZIP file with a manifest that lists every entry
//! together with its size and SHA-256. Files are treated as untrusted input.

use std::collections::{BTreeMap, HashSet};
use std::fs::File;
use std::io::{Cursor, Read, Seek, Write};
use std::path::Path;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::error::{Error, Result};

pub type Entries = BTreeMap<String, Vec<u8>>;

const FORMAT: &str = "plana";
const CONTAINER_VERSION: u32 = 1;
const MANIFEST: &str = "manifest.json";
pub const THUMBNAIL: &str = "thumbnails/cover.png";

#[derive(Clone, Copy)]
pub struct Limits {
    pub archive: u64,
    pub entries: usize,
    pub entry: u64,
    pub json: u64,
    pub total: u64,
}

pub const LIMITS: Limits =
    Limits { archive: 1 << 30, entries: 10_000, entry: 256 << 20, json: 64 << 20, total: 1 << 30 };

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    format: String,
    container_version: u32,
    app_version: String,
    files: BTreeMap<String, FileRecord>,
}

#[derive(Serialize, Deserialize)]
struct FileRecord {
    size: u64,
    sha256: String,
}

fn hash(data: &[u8]) -> String {
    Sha256::digest(data).iter().map(|b| format!("{b:02x}")).collect()
}

/// Accepts only the paths that the format defines. This is an allowlist, so
/// absolute paths, `..`, drive letters and backslashes can never get through.
fn is_allowed(name: &str) -> bool {
    let plain = |s: &str| {
        !s.is_empty()
            && s.len() <= 80
            && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    };
    let file = |s: &str, extensions: &[&str]| {
        s.rsplit_once('.').is_some_and(|(stem, ext)| plain(stem) && extensions.contains(&ext))
    };
    match name.split('/').collect::<Vec<_>>().as_slice() {
        ["document.json"] => true,
        ["slides" | "flows", f] => file(f, &["json"]),
        ["assets", "images", f] => file(f, &["png", "jpg", "webp"]),
        ["thumbnails", f] => file(f, &["png"]),
        _ => false,
    }
}

/// Reads at most `limit` bytes, whatever size the ZIP header claims.
fn read_limited(reader: impl Read, limit: u64) -> Result<Vec<u8>> {
    let mut data = Vec::new();
    reader.take(limit + 1).read_to_end(&mut data).map_err(|e| {
        // Corrupt deflate data and CRC mismatches surface as these kinds.
        match e.kind() {
            std::io::ErrorKind::InvalidData
            | std::io::ErrorKind::InvalidInput
            | std::io::ErrorKind::UnexpectedEof
            | std::io::ErrorKind::Other => Error::InvalidFile(e.to_string()),
            _ => Error::Io(e),
        }
    })?;
    if data.len() as u64 > limit {
        return Err(Error::LimitExceeded("entry size"));
    }
    Ok(data)
}

fn open_archive<R: Read + Seek>(reader: R, limits: &Limits) -> Result<(ZipArchive<R>, Manifest)> {
    let mut archive = ZipArchive::new(reader)?;
    if archive.len() > limits.entries {
        return Err(Error::LimitExceeded("number of entries"));
    }
    let raw = read_limited(archive.by_name(MANIFEST)?, limits.json)?;
    let manifest: Manifest =
        serde_json::from_slice(&raw).map_err(|e| Error::InvalidFile(format!("manifest: {e}")))?;
    if manifest.format != FORMAT {
        return Err(Error::InvalidFile("unknown format".into()));
    }
    if manifest.container_version > CONTAINER_VERSION {
        return Err(Error::NewerVersion(manifest.container_version));
    }
    Ok((archive, manifest))
}

pub fn read<R: Read + Seek>(reader: R, limits: &Limits) -> Result<Entries> {
    let (mut archive, manifest) = open_archive(reader, limits)?;
    let mut entries = Entries::new();
    let mut total = 0_u64;
    for index in 0..archive.len() {
        let file = archive.by_index(index)?;
        let name = file.name()?.into_owned();
        if name == MANIFEST {
            continue;
        }
        if !file.is_file() || !is_allowed(&name) {
            return Err(Error::InvalidFile(format!("unexpected entry {name:?}")));
        }
        let limit = if name.ends_with(".json") { limits.json } else { limits.entry };
        let data = read_limited(file, limit.min(limits.total - total))?;
        total += data.len() as u64;
        let record = manifest
            .files
            .get(&name)
            .ok_or_else(|| Error::InvalidFile(format!("{name} is not in the manifest")))?;
        if record.size != data.len() as u64 || record.sha256 != hash(&data) {
            return Err(Error::InvalidFile(format!("{name} is damaged")));
        }
        if entries.insert(name, data).is_some() {
            return Err(Error::InvalidFile("duplicate entry".into()));
        }
    }
    if entries.len() != manifest.files.len() {
        return Err(Error::InvalidFile("entries are missing".into()));
    }
    Ok(entries)
}

pub fn read_file(path: &Path, limits: &Limits) -> Result<Entries> {
    let file = File::open(path)?;
    if file.metadata()?.len() > limits.archive {
        return Err(Error::LimitExceeded("file size"));
    }
    read(std::io::BufReader::new(file), limits)
}

/// Reads only the cover image, for the list of recent projects.
pub fn read_thumbnail(path: &Path) -> Result<Vec<u8>> {
    let (mut archive, _) = open_archive(std::io::BufReader::new(File::open(path)?), &LIMITS)?;
    read_limited(archive.by_name(THUMBNAIL)?, 4 << 20)
}

pub fn write<W: Write + Seek>(writer: W, entries: &Entries) -> Result<W> {
    let mut files = BTreeMap::new();
    for (name, data) in entries {
        if !is_allowed(name) {
            return Err(Error::InvalidFile(format!("unexpected entry {name:?}")));
        }
        files.insert(name.clone(), FileRecord { size: data.len() as u64, sha256: hash(data) });
    }
    let manifest = Manifest {
        format: FORMAT.into(),
        container_version: CONTAINER_VERSION,
        app_version: env!("CARGO_PKG_VERSION").into(),
        files,
    };
    let manifest = serde_json::to_vec_pretty(&manifest).map_err(|_| Error::BadRequest)?;

    let mut zip = ZipWriter::new(writer);
    let deflate = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    // Images are already compressed.
    let store = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    zip.start_file(MANIFEST, deflate)?;
    zip.write_all(&manifest)?;
    for (name, data) in entries {
        zip.start_file(name.as_str(), if name.ends_with(".json") { deflate } else { store })?;
        zip.write_all(data)?;
    }
    Ok(zip.finish()?)
}

/// Writes to a temporary file in the same folder, reads it back, then replaces
/// the target. A crash at any point leaves the previous file untouched.
pub fn write_file(path: &Path, entries: &Entries, limits: &Limits) -> Result<()> {
    let total: u64 = entries.values().map(|d| d.len() as u64).sum();
    if total > limits.total || entries.len() >= limits.entries {
        return Err(Error::LimitExceeded("project size"));
    }
    let folder = path.parent().ok_or(Error::BadRequest)?;
    let mut temp = tempfile::Builder::new().prefix(".plana-").suffix(".tmp").tempfile_in(folder)?;
    write(temp.as_file_mut(), entries)?;
    temp.as_file().sync_all()?;
    let written = read_file(temp.path(), limits)?;
    if written != *entries {
        return Err(Error::InvalidFile("verification after writing failed".into()));
    }
    temp.persist(path).map_err(|e| Error::Io(e.error))?;
    Ok(())
}

#[derive(Serialize, Deserialize)]
struct FrameHeader {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    path: Option<String>,
    entries: Vec<FrameEntry>,
}

#[derive(Serialize, Deserialize)]
struct FrameEntry {
    name: String,
    size: usize,
}

/// Packs entries for the binary IPC channel:
/// `u32 LE header length | JSON header | data of all entries`.
pub fn encode_frame(entries: &Entries) -> Result<Vec<u8>> {
    let header = FrameHeader {
        path: None,
        entries: entries
            .iter()
            .map(|(n, d)| FrameEntry { name: n.clone(), size: d.len() })
            .collect(),
    };
    let header = serde_json::to_vec(&header).map_err(|_| Error::BadRequest)?;
    let length = u32::try_from(header.len()).map_err(|_| Error::BadRequest)?;
    let mut out =
        Vec::with_capacity(4 + header.len() + entries.values().map(Vec::len).sum::<usize>());
    out.extend_from_slice(&length.to_le_bytes());
    out.extend_from_slice(&header);
    entries.values().for_each(|d| out.extend_from_slice(d));
    Ok(out)
}

pub fn decode_frame(frame: &[u8]) -> Result<(Option<String>, Entries)> {
    let (length, rest) = frame.split_first_chunk::<4>().ok_or(Error::BadRequest)?;
    let (header, mut data) =
        rest.split_at_checked(u32::from_le_bytes(*length) as usize).ok_or(Error::BadRequest)?;
    let header: FrameHeader = serde_json::from_slice(header).map_err(|_| Error::BadRequest)?;
    let mut seen = HashSet::new();
    let mut entries = Entries::new();
    for entry in header.entries {
        let (content, tail) = data.split_at_checked(entry.size).ok_or(Error::BadRequest)?;
        data = tail;
        if !seen.insert(entry.name.clone()) {
            return Err(Error::BadRequest);
        }
        entries.insert(entry.name, content.to_vec());
    }
    if data.is_empty() { Ok((header.path, entries)) } else { Err(Error::BadRequest) }
}

pub fn read_bytes(data: &[u8]) -> Result<Entries> {
    if data.len() as u64 > LIMITS.archive {
        return Err(Error::LimitExceeded("file size"));
    }
    read(Cursor::new(data), &LIMITS)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Entries {
        Entries::from([
            ("document.json".into(), br#"{"title":"\u65e5\u672c"}"#.to_vec()),
            ("slides/a-1.json".into(), b"{}".to_vec()),
            ("assets/images/ff00.png".into(), vec![7; 5000]),
        ])
    }

    /// Builds an archive without any of the checks done by `write`.
    fn raw_zip(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, data) in files {
            zip.start_file(*name, SimpleFileOptions::default()).unwrap();
            zip.write_all(data).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    fn manifest_for(files: &[(&str, &[u8])], version: u32) -> Vec<u8> {
        let files = files
            .iter()
            .map(|(n, d)| ((*n).to_owned(), FileRecord { size: d.len() as u64, sha256: hash(d) }))
            .collect();
        serde_json::to_vec(&Manifest {
            format: FORMAT.into(),
            container_version: version,
            app_version: "0".into(),
            files,
        })
        .unwrap()
    }

    fn with_manifest(files: &[(&str, &[u8])]) -> Vec<u8> {
        let manifest = manifest_for(files, 1);
        let mut all: Vec<(&str, &[u8])> = vec![(MANIFEST, &manifest)];
        all.extend_from_slice(files);
        raw_zip(&all)
    }

    #[test]
    fn round_trips_through_a_file_and_replaces_atomically() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("日本語 テスト.plana");
        std::fs::write(&path, b"previous").unwrap();
        write_file(&path, &sample(), &LIMITS).unwrap();
        assert_eq!(read_file(&path, &LIMITS).unwrap(), sample());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1, "no temporary files remain");
    }

    #[test]
    fn a_failed_save_keeps_the_previous_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.plana");
        std::fs::write(&path, b"previous").unwrap();
        let bad = Entries::from([("../evil.json".into(), vec![])]);
        assert!(write_file(&path, &bad, &LIMITS).is_err());
        let tiny = Limits { total: 10, ..LIMITS };
        assert!(matches!(write_file(&path, &sample(), &tiny), Err(Error::LimitExceeded(_))));
        assert_eq!(std::fs::read(&path).unwrap(), b"previous");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn rejects_unexpected_paths() {
        for name in [
            "../evil.json",
            "slides/../../evil.json",
            "/etc/passwd",
            "C:/evil.json",
            "slides\\a.json",
            "slides/a.exe",
            "slides/",
            "slides/.json",
            "assets/images/a.svg",
            "other.json",
            "slides/a/b.json",
        ] {
            assert!(!is_allowed(name), "{name}");
            let data = with_manifest(&[("document.json", b"{}"), (name, b"x")]);
            assert!(matches!(read_bytes(&data), Err(Error::InvalidFile(_))), "{name}");
        }
    }

    #[test]
    fn stops_decompression_bombs() {
        let bomb = vec![0_u8; 3 << 20];
        let data = with_manifest(&[("assets/images/a.png", &bomb), ("assets/images/b.png", &bomb)]);
        assert!(data.len() < 100_000);
        let read_with = |limits: Limits| read(Cursor::new(&data), &limits);
        assert!(read_with(LIMITS).is_ok());
        assert!(matches!(
            read_with(Limits { entry: 1 << 20, ..LIMITS }),
            Err(Error::LimitExceeded(_))
        ));
        assert!(matches!(
            read_with(Limits { total: 4 << 20, ..LIMITS }),
            Err(Error::LimitExceeded(_))
        ));
        assert!(matches!(read_with(Limits { entries: 2, ..LIMITS }), Err(Error::LimitExceeded(_))));
    }

    #[test]
    fn detects_damage_and_inconsistent_manifests() {
        let mut data = write(Cursor::new(Vec::new()), &sample()).unwrap().into_inner();
        let position = data.windows(100).position(|w| w == [7; 100]).unwrap();
        data[position] = 8;
        assert!(matches!(read_bytes(&data), Err(Error::InvalidFile(_))));

        let manifest = manifest_for(&[("document.json", b"{}"), ("slides/a.json", b"{}")], 1);
        let missing = raw_zip(&[(MANIFEST, &manifest), ("document.json", b"{}")]);
        assert!(matches!(read_bytes(&missing), Err(Error::InvalidFile(_))));
        let altered =
            raw_zip(&[(MANIFEST, &manifest), ("document.json", b"[]"), ("slides/a.json", b"{}")]);
        assert!(matches!(read_bytes(&altered), Err(Error::InvalidFile(_))));
        assert!(matches!(read_bytes(b"not a zip"), Err(Error::InvalidFile(_))));
        assert!(matches!(read_bytes(&raw_zip(&[("a", b"")])), Err(Error::InvalidFile(_))));
    }

    #[test]
    fn reports_newer_containers() {
        let manifest = manifest_for(&[], 2);
        assert!(matches!(
            read_bytes(&raw_zip(&[(MANIFEST, &manifest)])),
            Err(Error::NewerVersion(2))
        ));
    }

    #[test]
    fn frames_round_trip_and_reject_garbage() {
        let frame = encode_frame(&sample()).unwrap();
        assert_eq!(decode_frame(&frame).unwrap(), (None, sample()));
        assert!(decode_frame(&frame[..frame.len() - 1]).is_err());
        assert!(decode_frame(&[&frame[..], b"x"].concat()).is_err());
        assert!(decode_frame(&[255, 255, 255, 255, 0]).is_err());
        assert!(decode_frame(&[]).is_err());
    }
}
