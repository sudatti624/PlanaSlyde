use serde::Serialize;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    Io(#[from] std::io::Error),
    #[error("not a valid .plana file: {0}")]
    InvalidFile(String),
    #[error("the file was created by a newer version (format {0})")]
    NewerVersion(u32),
    #[error("the file exceeds the safety limits: {0}")]
    LimitExceeded(&'static str),
    #[error("access to this path was not granted")]
    AccessDenied,
    #[error("malformed request")]
    BadRequest,
}

pub type Result<T> = std::result::Result<T, Error>;

impl Error {
    /// Stable identifier used by the UI to pick a localized message.
    fn code(&self) -> &'static str {
        match self {
            Self::Io(e) if e.kind() == std::io::ErrorKind::NotFound => "not-found",
            Self::Io(_) => "io",
            Self::InvalidFile(_) => "invalid-file",
            Self::NewerVersion(_) => "newer-version",
            Self::LimitExceeded(_) => "limit-exceeded",
            Self::AccessDenied => "access-denied",
            Self::BadRequest => "bad-request",
        }
    }
}

impl From<zip::result::ZipError> for Error {
    fn from(e: zip::result::ZipError) -> Self {
        match e {
            zip::result::ZipError::Io(e) => Self::Io(e),
            other => Self::InvalidFile(other.to_string()),
        }
    }
}

impl Serialize for Error {
    fn serialize<S: serde::Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut out = s.serialize_struct("Error", 2)?;
        out.serialize_field("code", self.code())?;
        out.serialize_field("message", &self.to_string())?;
        out.end()
    }
}
