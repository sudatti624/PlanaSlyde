//! PowerPoint files are ZIP files as well. What is inside is read and written by the
//! web view (`src/engine/pptx`). This module keeps the archive itself harmless.

use std::collections::{BTreeMap, HashSet};
use std::fs::File;
use std::io::{Cursor, Read, Seek, Write};
use std::path::Path;

use serde::Serialize;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::container::{Entries, LIMITS, Limits, Project, read_error, read_limited};
use crate::error::{Error, Result};
use crate::media::{self, Media, copy_hashed};

const MEDIA: &str = "ppt/media/";
/// Lists the video and audio files, which stay outside of the web view.
const LIST: &str = "media.json";
/// Enough to recognize a format.
const HEAD: usize = 64;

#[derive(Serialize)]
struct Stored {
    name: String,
    size: u64,
}

/// Only what is looked at later. Names are never used as paths on the disk.
fn is_wanted(name: &str) -> bool {
    let known = name == "_rels/.rels" || name.starts_with("ppt/");
    let part = [".xml", ".rels"].iter().any(|e| name.ends_with(e));
    known && name.len() <= 300 && (part || name.starts_with(MEDIA)) && !name.ends_with('/')
}

/// The extension under which a video or audio file is stored.
fn media_extension(name: &str) -> Option<String> {
    let extension = name.rsplit_once('.')?.1.to_ascii_lowercase();
    let extension = if extension == "m4v" { "mp4".into() } else { extension };
    media::is_extension(&extension).then_some(extension)
}

pub fn read<R: Read + Seek>(reader: R, limits: &Limits, store: &Media) -> Result<Project> {
    let mut archive = ZipArchive::new(reader)?;
    if archive.len() > limits.entries {
        return Err(Error::LimitExceeded("number of entries"));
    }
    let mut entries = Entries::new();
    let mut list = BTreeMap::new();
    let mut total = 0_u64;
    let mut media_total = 0_u64;
    for index in 0..archive.len() {
        let file = archive.by_index(index)?;
        let name = file.name()?.trim_start_matches('/').to_owned();
        if !file.is_file() || !is_wanted(&name) {
            continue;
        }
        let data = if let Some(extension) = media_extension(&name) {
            let limit = limits.media.min(limits.media_total - media_total);
            let mut target = store.temporary()?;
            let (size, hash) = copy_hashed(file, &mut target, limit)
                .map_err(read_error)?
                .ok_or(Error::LimitExceeded("media size"))?;
            media_total += size;
            let stored = format!("{hash}.{extension}");
            let mut head = Vec::new();
            File::open(target.path())?.take(HEAD as u64).read_to_end(&mut head)?;
            store.keep(target, &stored)?;
            list.insert(name.clone(), Stored { name: stored, size });
            head
        } else {
            let limit =
                if name.starts_with(MEDIA) { limits.entry } else { limits.json.min(limits.entry) };
            read_limited(file, limit.min(limits.total - total))?
        };
        total += data.len() as u64;
        if entries.insert(name, data).is_some() {
            return Err(Error::InvalidFile("duplicate entry".into()));
        }
    }
    if !entries.contains_key("_rels/.rels") {
        return Err(Error::InvalidFile("not an Office file".into()));
    }
    entries.insert(LIST.into(), serde_json::to_vec(&list).map_err(|_| Error::BadRequest)?);
    Ok(Project { entries, media: Default::default() })
}

pub fn read_file(path: &Path, store: &Media) -> Result<Project> {
    let file = File::open(path)?;
    if file.metadata()?.len() > LIMITS.archive {
        return Err(Error::LimitExceeded("file size"));
    }
    read(std::io::BufReader::new(file), &LIMITS, store)
}

pub fn read_bytes(data: &[u8], store: &Media) -> Result<Project> {
    read(Cursor::new(data), &LIMITS, store)
}

/// The list of types comes first, as Office does it.
pub fn write<W: Write + Seek>(writer: W, project: &Project, store: &Media) -> Result<()> {
    const TYPES: &str = "[Content_Types].xml";
    let mut zip = ZipWriter::new(writer);
    let deflate = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let plain = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let types = project.entries.get(TYPES).ok_or(Error::BadRequest)?;
    zip.start_file(TYPES, deflate)?;
    zip.write_all(types)?;
    let mut seen = HashSet::new();
    for (name, data) in project.entries.iter().filter(|(name, _)| *name != TYPES) {
        let compressed = name.starts_with(MEDIA) || name.ends_with(".xlsx");
        zip.start_file(name.as_str(), if compressed { plain } else { deflate })?;
        zip.write_all(data)?;
        seen.insert(name);
    }
    for name in &project.media {
        let short = name.strip_prefix(MEDIA).ok_or(Error::BadRequest)?;
        if seen.contains(name) {
            return Err(Error::BadRequest);
        }
        let mut file = File::open(store.find(short)?)?;
        zip.start_file(name.as_str(), plain.large_file(file.metadata()?.len() >= u32::MAX as u64))?;
        std::io::copy(&mut file, &mut zip)?;
    }
    zip.finish()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn zip(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, data) in files {
            zip.start_file(*name, SimpleFileOptions::default()).unwrap();
            zip.write_all(data).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    fn store() -> (tempfile::TempDir, Media) {
        let dir = tempfile::tempdir().unwrap();
        let media = Media::new(dir.path().join("media"));
        (dir, media)
    }

    #[test]
    fn keeps_only_what_is_needed() {
        let (_dir, store) = store();
        let data = zip(&[
            ("_rels/.rels", b"<r/>"),
            ("ppt/presentation.xml", b"<p/>"),
            ("ppt/vbaProject.bin", b"macro"),
            ("ppt/embeddings/a.xlsx", b"x"),
            ("../evil.xml", b"x"),
            ("ppt/media/image1.png", b"png"),
            ("ppt/media/clip.M4V", &[7; 100]),
        ]);
        let project = read_bytes(&data, &store).unwrap();
        let names: Vec<_> = project.entries.keys().map(String::as_str).collect();
        assert_eq!(
            names,
            [
                "_rels/.rels",
                "media.json",
                "ppt/media/clip.M4V",
                "ppt/media/image1.png",
                "ppt/presentation.xml"
            ]
        );
        assert_eq!(project.entries["ppt/media/clip.M4V"], [7; 64]);
        let list: serde_json::Value =
            serde_json::from_slice(&project.entries["media.json"]).unwrap();
        let clip = &list["ppt/media/clip.M4V"];
        assert_eq!(clip["size"], 100);
        assert!(clip["name"].as_str().unwrap().ends_with(".mp4"));
        assert!(store.find(clip["name"].as_str().unwrap()).is_ok());
    }

    #[test]
    fn refuses_archives_that_are_something_else_or_too_large() {
        let (_dir, store) = store();
        assert!(read_bytes(b"nothing", &store).is_err());
        assert!(read_bytes(&zip(&[("word/document.xml", b"x")]), &store).is_err());
        let small = Limits { json: 10, ..LIMITS };
        let data = zip(&[("_rels/.rels", b"<r/>"), ("ppt/a.xml", &[b' '; 11])]);
        assert!(matches!(read(Cursor::new(data), &small, &store), Err(Error::LimitExceeded(_))));
    }

    #[test]
    fn writes_what_it_can_read() {
        let (_dir, store) = store();
        let clip = read_bytes(&zip(&[("_rels/.rels", b"x"), ("ppt/media/a.mp4", b"film")]), &store)
            .unwrap();
        let list: serde_json::Value = serde_json::from_slice(&clip.entries["media.json"]).unwrap();
        let name = format!("ppt/media/{}", list["ppt/media/a.mp4"]["name"].as_str().unwrap());
        let mut project = Project::default();
        for (name, data) in
            [("[Content_Types].xml", "t"), ("_rels/.rels", "r"), ("ppt/slides/slide1.xml", "s")]
        {
            project.entries.insert(name.into(), data.into());
        }
        project.media.insert(name.clone());
        let mut out = Cursor::new(Vec::new());
        write(&mut out, &project, &store).unwrap();
        let bytes = out.into_inner();
        assert_eq!(
            ZipArchive::new(Cursor::new(&bytes)).unwrap().name_for_index(0).unwrap().unwrap(),
            "[Content_Types].xml"
        );
        let again = read_bytes(&bytes, &store).unwrap();
        assert_eq!(again.entries["ppt/slides/slide1.xml"], b"s");
        assert_eq!(again.entries[&name], b"film");
        project.media.insert("ppt/media/../x".into());
        assert!(write(Cursor::new(Vec::new()), &project, &store).is_err());
    }
}
