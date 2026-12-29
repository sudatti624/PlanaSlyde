//! Video and audio files of the open projects. They stay on disk, in a folder of
//! the running app, and are never held in memory as a whole. A file is named after
//! the SHA-256 of its content, so names from outside can be checked completely.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::http::{Request, Response, StatusCode, header};
use tempfile::NamedTempFile;

use crate::error::{Error, Result};

/// Largest single file.
pub const MAX_FILE: u64 = 2 << 30;
/// Players ask for the next part themselves, so one answer never has to be large.
const MAX_ANSWER: u64 = 2 << 20;
const TYPES: [(&str, &str); 7] = [
    ("mp4", "video/mp4"),
    ("webm", "video/webm"),
    ("mp3", "audio/mpeg"),
    ("wav", "audio/wav"),
    ("ogg", "audio/ogg"),
    ("m4a", "audio/mp4"),
    ("flac", "audio/flac"),
];

/// Only for programs that show the presentation. Projects keep pictures themselves.
const PICTURES: [(&str, &str); 5] = [
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("webp", "image/webp"),
    ("gif", "image/gif"),
    ("svg", "image/svg+xml"),
];
/// Opened by itself, an SVG is a page that could run scripts.
const PICTURE_POLICY: &str = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

/// The hash and the media type behind a name such as `<sha256>.mp4`.
fn parse(name: &str) -> Option<(&str, &'static str)> {
    parse_as(name, &TYPES)
}

fn parse_as<'a>(name: &'a str, types: &[(&str, &'static str)]) -> Option<(&'a str, &'static str)> {
    let (hash, extension) = name.split_once('.')?;
    let valid =
        hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
    let (_, mime) = types.iter().find(|(e, _)| *e == extension)?;
    valid.then_some((hash, *mime))
}

pub fn is_extension(extension: &str) -> bool {
    TYPES.iter().any(|(e, _)| *e == extension)
}

pub fn is_name(name: &str) -> bool {
    parse(name).is_some()
}

pub fn hex(hasher: Sha256) -> String {
    hasher.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

/// Copies at most `limit` bytes. Returns the size and the hash of what was copied.
pub fn copy_hashed(
    mut from: impl Read,
    to: &mut dyn Write,
    limit: u64,
) -> std::io::Result<Option<(u64, String)>> {
    let mut hasher = Sha256::new();
    let mut size = 0;
    let mut buffer = vec![0; 1 << 20];
    loop {
        let n = from.read(&mut buffer)?;
        if n == 0 {
            return Ok(Some((size, hex(hasher))));
        }
        size += n as u64;
        if size > limit {
            return Ok(None);
        }
        hasher.update(&buffer[..n]);
        to.write_all(&buffer[..n])?;
    }
}

struct Import {
    file: NamedTempFile,
    hasher: Sha256,
    size: u64,
}

pub struct Media {
    folder: PathBuf,
    import: Mutex<Option<Import>>,
}

impl Media {
    /// The folder is created with the first file.
    pub fn new(folder: PathBuf) -> Self {
        Self { folder, import: Mutex::new(None) }
    }

    /// The place of a file that is present.
    pub fn find(&self, name: &str) -> Result<PathBuf> {
        let path = self.folder.join(name);
        if is_name(name) && path.is_file() {
            Ok(path)
        } else {
            Err(Error::InvalidFile(format!("{name} is missing")))
        }
    }

    pub fn temporary(&self) -> Result<NamedTempFile> {
        std::fs::create_dir_all(&self.folder)?;
        Ok(NamedTempFile::new_in(&self.folder)?)
    }

    /// Takes over a complete file. Its content has to match the name.
    pub fn keep(&self, file: NamedTempFile, name: &str) -> Result<()> {
        if !is_name(name) {
            return Err(Error::BadRequest);
        }
        let path = self.folder.join(name);
        // The same content is already there. It may be playing right now.
        if !path.is_file() {
            file.persist(path).map_err(|e| Error::Io(e.error))?;
        }
        Ok(())
    }

    fn import(&self) -> std::sync::MutexGuard<'_, Option<Import>> {
        self.import.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Copies a file the user has chosen. Returns its hash.
    pub fn take(&self, path: &Path, extension: &str) -> Result<String> {
        let mut target = self.temporary()?;
        let (_, hash) = copy_hashed(File::open(path)?, &mut target, MAX_FILE)?
            .ok_or(Error::LimitExceeded("media size"))?;
        self.keep(target, &format!("{hash}.{extension}"))?;
        Ok(hash)
    }

    /// Starts to receive a file. One that was not finished is dropped.
    pub fn begin(&self) -> Result<()> {
        let file = self.temporary()?;
        *self.import() = Some(Import { file, hasher: Sha256::new(), size: 0 });
        Ok(())
    }

    pub fn write(&self, data: &[u8]) -> Result<()> {
        let mut state = self.import();
        let import = state.as_mut().ok_or(Error::BadRequest)?;
        import.size += data.len() as u64;
        let result = if import.size > MAX_FILE {
            Err(Error::LimitExceeded("media size"))
        } else {
            import.file.write_all(data).map_err(Error::Io)
        };
        if result.is_err() {
            *state = None;
        } else {
            import.hasher.update(data);
        }
        result
    }

    /// Returns the hash of the received file.
    pub fn finish(&self, extension: &str) -> Result<String> {
        let import = self.import().take().ok_or(Error::BadRequest)?;
        let hash = hex(import.hasher);
        self.keep(import.file, &format!("{hash}.{extension}"))?;
        Ok(hash)
    }

    /// Drops a file that is only partly received.
    pub fn cancel(&self) {
        *self.import() = None;
    }

    /// Takes the files of another app that has ended. Returns their names.
    pub fn adopt(&self, other: &Path) -> Result<Vec<String>> {
        let Ok(entries) = std::fs::read_dir(other) else { return Ok(Vec::new()) };
        std::fs::create_dir_all(&self.folder)?;
        let mut names = Vec::new();
        for entry in entries {
            let entry = entry?;
            let Ok(name) = entry.file_name().into_string() else { continue };
            if !is_name(&name) {
                continue;
            }
            let target = self.folder.join(&name);
            if !target.exists() && std::fs::hard_link(entry.path(), &target).is_err() {
                std::fs::copy(entry.path(), &target)?;
            }
            names.push(name);
        }
        Ok(names)
    }

    /// Keeps a picture until the app ends.
    pub fn keep_picture(&self, name: &str, data: &[u8]) -> Result<()> {
        let (hash, _) = parse_as(name, &PICTURES).ok_or(Error::BadRequest)?;
        let mut hasher = Sha256::new();
        hasher.update(data);
        if hex(hasher) != hash {
            return Err(Error::BadRequest);
        }
        let path = self.folder.join(name);
        if !path.is_file() {
            let mut file = self.temporary()?;
            file.write_all(data)?;
            file.persist(path).map_err(|e| Error::Io(e.error))?;
        }
        Ok(())
    }

    /// Answers another program: pictures as a whole, the rest in parts.
    pub fn share(&self, name: &str, range: Option<&str>) -> Response<Vec<u8>> {
        let Some((_, mime)) = parse_as(name, &PICTURES) else {
            return self.part(name, range).unwrap_or_else(status);
        };
        std::fs::read(self.folder.join(name))
            .ok()
            .and_then(|data| {
                Response::builder()
                    .header(header::CONTENT_TYPE, mime)
                    .header(header::CONTENT_SECURITY_POLICY, PICTURE_POLICY)
                    .body(data)
                    .ok()
            })
            .unwrap_or_else(|| status(StatusCode::NOT_FOUND))
    }

    /// Answers a player. It always gets a part of the file, starting where it asked for.
    pub fn answer(&self, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
        let range = request.headers().get(header::RANGE).and_then(|v| v.to_str().ok());
        self.part(request.uri().path().trim_start_matches('/'), range).unwrap_or_else(status)
    }

    fn part(
        &self,
        name: &str,
        range: Option<&str>,
    ) -> std::result::Result<Response<Vec<u8>>, StatusCode> {
        let gone = |_| StatusCode::NOT_FOUND;
        let (_, mime) = parse(name).ok_or(StatusCode::NOT_FOUND)?;
        let mut file = File::open(self.folder.join(name)).map_err(gone)?;
        let size = file.metadata().map_err(gone)?.len();
        let (start, end) = byte_range(range.unwrap_or("bytes=0-"), size)
            .ok_or(StatusCode::RANGE_NOT_SATISFIABLE)?;
        let end = end.min(start + MAX_ANSWER - 1);
        file.seek(SeekFrom::Start(start)).map_err(gone)?;
        let mut data = Vec::new();
        file.take(end - start + 1).read_to_end(&mut data).map_err(gone)?;
        Response::builder()
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_TYPE, mime)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{size}"))
            // Video frames are drawn with WebGL, which refuses pictures of unknown origin.
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .body(data)
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
    }
}

/// Enough to tell the format.
const HEAD: u64 = 64;
const MAX_PICTURE: u64 = 256 << 20;

/// What the web view learns about a chosen file. The path stays here.
#[derive(Serialize)]
pub struct PickedFile {
    name: String,
    size: u64,
    head: Vec<u8>,
}

/// The files the user has chosen last. Only these can be read.
#[derive(Default)]
pub struct Picked(Mutex<Vec<PathBuf>>);

impl Picked {
    pub fn set(&self, paths: Vec<PathBuf>) -> Result<Vec<PickedFile>> {
        let files = paths.iter().map(|path| {
            let file = File::open(path)?;
            let size = file.metadata()?.len();
            let mut head = Vec::new();
            file.take(HEAD).read_to_end(&mut head)?;
            let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
            Ok(PickedFile { name, size, head })
        });
        let files = files.collect::<Result<_>>()?;
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = paths;
        Ok(files)
    }

    pub fn path(&self, index: usize) -> Result<PathBuf> {
        let paths = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        paths.get(index).cloned().ok_or(Error::AccessDenied)
    }

    pub fn picture(&self, index: usize) -> Result<Vec<u8>> {
        let mut data = Vec::new();
        File::open(self.path(index)?)?.take(MAX_PICTURE + 1).read_to_end(&mut data)?;
        if data.len() as u64 > MAX_PICTURE {
            return Err(Error::LimitExceeded("picture size"));
        }
        Ok(data)
    }
}

fn status(code: StatusCode) -> Response<Vec<u8>> {
    let mut response = Response::new(Vec::new());
    *response.status_mut() = code;
    response
}

pub fn refuse() -> Response<Vec<u8>> {
    status(StatusCode::FORBIDDEN)
}

/// First and last byte of a range such as `bytes=0-`, `bytes=5-9` or `bytes=-500`.
fn byte_range(text: &str, size: u64) -> Option<(u64, u64)> {
    let (start, end) = text.strip_prefix("bytes=")?.split(',').next()?.trim().split_once('-')?;
    let last = size.checked_sub(1)?;
    let (start, end) = if start.is_empty() {
        (size.saturating_sub(end.parse().ok()?), last)
    } else {
        let end = if end.is_empty() { last } else { end.parse::<u64>().ok()?.min(last) };
        (start.parse().ok()?, end)
    };
    (start <= end).then_some((start, end))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store(media: &Media, data: &[u8], extension: &str) -> String {
        media.begin().unwrap();
        for part in data.chunks(3) {
            media.write(part).unwrap();
        }
        format!("{}.{extension}", media.finish(extension).unwrap())
    }

    #[test]
    fn stores_files_under_their_hash() {
        let dir = tempfile::tempdir().unwrap();
        let media = Media::new(dir.path().join("media"));
        let name = store(&media, b"0123456789", "mp4");
        assert!(
            name.starts_with("84d89877f0d4041efb6bf91a16f0248f2fd573e6af05c19f96bedb9f882f7882")
        );
        assert_eq!(std::fs::read(media.find(&name).unwrap()).unwrap(), b"0123456789");
        assert_eq!(store(&media, b"0123456789", "mp4"), name);
        assert!(media.write(b"x").is_err(), "nothing has begun");
        media.begin().unwrap();
        media.cancel();
        assert!(media.finish("mp4").is_err());
        media.begin().unwrap();
        assert!(media.finish("exe").is_err());
        assert_eq!(std::fs::read_dir(dir.path().join("media")).unwrap().count(), 1);
    }

    #[test]
    fn reads_only_chosen_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("映像.mp4");
        std::fs::write(&path, vec![3; 100]).unwrap();
        let picked = Picked::default();
        assert!(picked.path(0).is_err());
        let files = picked.set(vec![path.clone()]).unwrap();
        assert_eq!(
            (files[0].name.as_str(), files[0].size, files[0].head.len()),
            ("映像.mp4", 100, 64)
        );
        assert_eq!(picked.picture(0).unwrap(), [3; 100]);
        assert!(picked.path(1).is_err());
        let media = Media::new(dir.path().join("media"));
        let hash = media.take(&picked.path(0).unwrap(), "mp4").unwrap();
        let kept = media.find(&format!("{hash}.mp4")).unwrap();
        assert_eq!(std::fs::read(kept).unwrap(), [3; 100]);
        assert!(path.is_file(), "the original stays");
        assert!(media.take(&path, "exe").is_err());
    }

    #[test]
    fn accepts_only_its_own_names() {
        let hash = "a".repeat(64);
        assert!(is_name(&format!("{hash}.webm")));
        for name in [
            format!("{hash}.exe"),
            format!("../{hash}.mp4"),
            format!("{hash}.mp4/.."),
            format!("{}.mp4", "A".repeat(64)),
            format!("{hash}.mp4:stream"),
            "a.mp4".into(),
            String::new(),
        ] {
            assert!(!is_name(&name), "{name}");
        }
    }

    #[test]
    fn answers_with_parts() {
        let dir = tempfile::tempdir().unwrap();
        let media = Media::new(dir.path().into());
        let name = store(&media, b"0123456789", "mp4");
        let ask = |path: &str, range: Option<&str>| {
            let mut request = Request::builder().uri(format!("http://media.localhost/{path}"));
            if let Some(range) = range {
                request = request.header("range", range);
            }
            media.answer(&request.body(Vec::new()).unwrap())
        };
        let part = ask(&name, Some("bytes=2-4"));
        assert_eq!((part.status().as_u16(), part.body().as_slice()), (206, b"234".as_slice()));
        assert_eq!(part.headers()["content-range"], "bytes 2-4/10");
        assert_eq!(part.headers()["content-type"], "video/mp4");
        assert_eq!(ask(&name, None).body(), b"0123456789");
        assert_eq!(ask(&name, Some("bytes=7-")).body(), b"789");
        assert_eq!(ask(&name, Some("bytes=-2")).body(), b"89");
        assert_eq!(ask(&name, Some("bytes=8-99")).body(), b"89");
        for range in
            ["bytes=10-", "bytes=5-4", "bytes=x-", "lines=1-2", "bytes=99999999999999999999-"]
        {
            assert_eq!(ask(&name, Some(range)).status(), 416, "{range}");
        }
        assert_eq!(ask("..%2Fsecret.mp4", None).status(), 404);
        assert_eq!(ask(&format!("{}.mp4", "0".repeat(64)), None).status(), 404);

        let large = store(&media, &vec![7; 5 << 20], "webm");
        assert_eq!(ask(&large, Some("bytes=0-")).body().len(), 2 << 20);
    }

    #[test]
    fn shares_pictures_as_a_whole() {
        let dir = tempfile::tempdir().unwrap();
        let media = Media::new(dir.path().into());
        let mut hasher = Sha256::new();
        hasher.update(b"picture");
        let name = format!("{}.png", hex(hasher));
        assert!(media.keep_picture(&name, b"other").is_err());
        assert!(media.keep_picture("../a.png", b"picture").is_err());
        assert_eq!(media.share(&name, None).status(), 404);
        media.keep_picture(&name, b"picture").unwrap();
        assert_eq!(media.share(&name, None).body(), b"picture");
        assert_eq!(media.answer(&Request::new(Vec::new())).status(), 404);
        assert!(!is_name(&name), "projects do not store pictures this way");
    }

    #[test]
    fn adopts_files_of_an_ended_app() {
        let dir = tempfile::tempdir().unwrap();
        let old = Media::new(dir.path().join("old"));
        let name = store(&old, b"abc", "mp3");
        std::fs::write(dir.path().join("old/other.txt"), b"x").unwrap();
        let new = Media::new(dir.path().join("new"));
        assert_eq!(new.adopt(&dir.path().join("old")).unwrap(), [name.as_str()]);
        assert_eq!(std::fs::read(new.find(&name).unwrap()).unwrap(), b"abc");
        assert!(new.adopt(&dir.path().join("none")).unwrap().is_empty());
    }
}
