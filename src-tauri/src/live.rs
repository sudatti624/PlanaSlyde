//! Shows the running presentation to other programs on this computer, such as the
//! browser source of OBS, and lets them control it. Off until the user switches it on.
//!
//! There are two keys: one only looks, the other only controls. This side checks
//! them and passes messages on. What they mean is up to the page.

use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use axum::Router;
use axum::extract::ws::{CloseFrame, Message, Utf8Bytes, WebSocket, WebSocketUpgrade};
use axum::extract::{Path, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header};
use axum::middleware::{Next, from_fn};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

use crate::error::{Error, Result};
use crate::keys::{hash, random_hex, save};
use crate::media::Media;

const DEFAULT_PORT: u16 = 6241;
const MAX_CONNECTIONS: usize = 16;
/// Clients only send short commands.
const MAX_MESSAGE: usize = 4096;
const HELLO_TIMEOUT: Duration = Duration::from_secs(5);
/// Tells a client that its key is not valid, so that it does not try again and again.
const BAD_KEY: u16 = 4401;
const IDLE: &str = r#"{"type":"status","presenting":false}"#;

const PAGE_POLICY: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; \
font-src 'self'; img-src 'self' blob: data:; media-src 'self'; connect-src 'self'; \
base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    View,
    Control,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    enabled: bool,
    port: u16,
    view_hash: Option<String>,
    control_hash: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self { enabled: false, port: DEFAULT_PORT, view_hash: None, control_hash: None }
    }
}

impl Settings {
    fn slot(&mut self, role: Role) -> &mut Option<String> {
        match role {
            Role::View => &mut self.view_hash,
            Role::Control => &mut self.control_hash,
        }
    }

    fn role(&self, key: &str) -> Option<Role> {
        let hash = Some(hash(key));
        if self.view_hash == hash {
            Some(Role::View)
        } else if self.control_hash == hash {
            Some(Role::Control)
        } else {
            None
        }
    }
}

/// What a program may ask for. Slides and branches are counted from 1.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "type", deny_unknown_fields)]
pub enum Command {
    Start,
    Next,
    Back,
    Restart,
    Media,
    End,
    Choose { number: u32 },
    GoTo { number: u32 },
}

#[derive(Clone, Default)]
struct Shown {
    /// Counts the presentations, so that a viewer notices a new one.
    count: u64,
    document: Option<Utf8Bytes>,
    cue: Option<Utf8Bytes>,
}

struct File {
    data: Vec<u8>,
    mime: String,
}

type ReadPage = dyn Fn(&str) -> Option<File> + Send + Sync;
type ReadAsset = dyn Fn(&str, Option<&str>) -> Response<Vec<u8>> + Send + Sync;

struct Hub {
    settings: Mutex<Settings>,
    shown: watch::Sender<Shown>,
    status: watch::Sender<Utf8Bytes>,
    /// Changes with the keys. Every connection then checks its own again.
    keys: watch::Sender<()>,
    viewers: AtomicUsize,
    controllers: AtomicUsize,
    command: Box<dyn Fn(Command) + Send + Sync>,
    page: Box<ReadPage>,
    asset: Box<ReadAsset>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Counts a connection for as long as it lives.
struct Counted<'a>(&'a AtomicUsize);

impl<'a> Counted<'a> {
    fn new(counter: &'a AtomicUsize) -> Self {
        counter.fetch_add(1, Ordering::Relaxed);
        Self(counter)
    }
}

impl Drop for Counted<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

#[derive(Clone)]
struct Server {
    hub: Arc<Hub>,
    stop: CancellationToken,
    open: Arc<AtomicUsize>,
}

/// From `Authorization: Bearer`, or from the address for programs that can only open one.
fn key_of<'a>(uri: &'a Uri, headers: &'a HeaderMap) -> Option<&'a str> {
    let bearer = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok());
    bearer.and_then(|v| v.strip_prefix("Bearer ")).or_else(|| value_of(uri, "key"))
}

fn value_of<'a>(uri: &'a Uri, name: &str) -> Option<&'a str> {
    uri.query()?.split('&').find_map(|pair| pair.strip_prefix(name)?.strip_prefix('='))
}

impl Server {
    fn allows(&self, role: Role, uri: &Uri, headers: &HeaderMap) -> bool {
        key_of(uri, headers).and_then(|key| lock(&self.hub.settings).role(key)) == Some(role)
    }

    /// The first message has to contain the key. It is not part of the address,
    /// because programs like to write addresses into their logs.
    async fn greet(&self, socket: &mut WebSocket) -> Option<(Role, String)> {
        #[derive(Deserialize)]
        #[serde(tag = "type", rename = "hello")]
        struct Hello {
            key: String,
        }
        let first = tokio::time::timeout(HELLO_TIMEOUT, socket.recv()).await.ok()??.ok()?;
        let hello: Hello = serde_json::from_str(first.to_text().ok()?).ok()?;
        let role = lock(&self.hub.settings).role(&hello.key)?;
        Some((role, hello.key))
    }

    async fn talk(self, mut socket: WebSocket) {
        if self.open.load(Ordering::Relaxed) >= MAX_CONNECTIONS {
            return;
        }
        let _open = Counted::new(&self.open);
        let Some((role, key)) = self.greet(&mut socket).await else {
            return refuse(&mut socket).await;
        };
        let hub = &self.hub;
        let _counted =
            Counted::new(if role == Role::View { &hub.viewers } else { &hub.controllers });
        let mut keys = hub.keys.subscribe();
        let mut shown = hub.shown.subscribe();
        let mut status = hub.status.subscribe();
        shown.mark_changed();
        status.mark_changed();
        let mut count = None;
        loop {
            let send = tokio::select! {
                () = self.stop.cancelled() => break,
                _ = keys.changed() => {
                    if lock(&hub.settings).role(&key) != Some(role) {
                        return refuse(&mut socket).await;
                    }
                    Vec::new()
                }
                _ = shown.changed(), if role == Role::View => {
                    let now = shown.borrow_and_update().clone();
                    let mut messages = Vec::new();
                    if count != Some(now.count) {
                        count = Some(now.count);
                        messages.push(now.document.unwrap_or(r#"{"type":"clear"}"#.into()));
                    }
                    messages.extend(now.cue);
                    messages
                }
                _ = status.changed(), if role == Role::Control => {
                    vec![status.borrow_and_update().clone()]
                }
                message = socket.recv() => match message {
                    Some(Ok(Message::Text(text))) if role == Role::Control => {
                        match serde_json::from_str(&text) {
                            Ok(command) => {
                                (hub.command)(command);
                                Vec::new()
                            }
                            Err(_) => vec![r#"{"type":"error","message":"unknown command"}"#.into()],
                        }
                    }
                    Some(Ok(Message::Close(_)) | Err(_)) | None => return,
                    Some(Ok(_)) => Vec::new(),
                },
            };
            for text in send {
                if socket.send(Message::Text(text)).await.is_err() {
                    return;
                }
            }
        }
        let _ = socket.send(Message::Close(None)).await;
    }
}

async fn refuse(socket: &mut WebSocket) {
    let frame = CloseFrame { code: BAD_KEY, reason: "invalid key".into() };
    let _ = socket.send(Message::Close(Some(frame))).await;
}

/// Browsers let any web page open a WebSocket to this computer, but they say which page
/// it is. Without this check, one could use up all connections without having a key.
fn is_foreign(headers: &HeaderMap) -> bool {
    let Some(origin) = headers.get(header::ORIGIN) else { return false };
    let host = headers.get(header::HOST).and_then(|v| v.to_str().ok()).unwrap_or_default();
    origin.to_str().ok().and_then(|o| o.strip_prefix("http://")) != Some(host)
}

async fn connect(
    State(server): State<Server>,
    headers: HeaderMap,
    upgrade: WebSocketUpgrade,
) -> Response {
    if is_foreign(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    upgrade
        .max_message_size(MAX_MESSAGE)
        .max_frame_size(MAX_MESSAGE)
        .on_upgrade(|socket| server.talk(socket))
}

fn json(code: StatusCode, body: Utf8Bytes) -> Response {
    (code, [(header::CONTENT_TYPE, "application/json")], body.to_string()).into_response()
}

/// Also takes GET, because that is all some control panels can send. Nobody gets
/// here without the key, so other web pages cannot make use of it.
async fn api(
    State(server): State<Server>,
    Path(name): Path<String>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
) -> Response {
    if !server.allows(Role::Control, &uri, &headers) {
        return json(StatusCode::UNAUTHORIZED, r#"{"error":"invalid key"}"#.into());
    }
    if method == Method::HEAD {
        return StatusCode::NO_CONTENT.into_response();
    }
    if name == "status" {
        let status = server.hub.status.borrow().clone();
        return json(StatusCode::OK, status);
    }
    let mut wanted = serde_json::json!({ "type": name });
    if let Some(number) = value_of(&uri, "number").and_then(|n| n.parse::<u32>().ok()) {
        wanted["number"] = number.into();
    }
    match serde_json::from_value(wanted) {
        Ok(command) => {
            (server.hub.command)(command);
            json(StatusCode::OK, r#"{"ok":true}"#.into())
        }
        Err(_) => json(StatusCode::NOT_FOUND, r#"{"error":"unknown command"}"#.into()),
    }
}

/// Pictures, video and audio of the presentation.
async fn file(
    State(server): State<Server>,
    Path(name): Path<String>,
    uri: Uri,
    headers: HeaderMap,
) -> Response {
    if !server.allows(Role::View, &uri, &headers) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let range = headers.get(header::RANGE).and_then(|v| v.to_str().ok()).map(str::to_owned);
    let hub = server.hub.clone();
    tokio::task::spawn_blocking(move || (hub.asset)(&name, range.as_deref()))
        .await
        .map_or(StatusCode::INTERNAL_SERVER_ERROR.into_response(), |r| {
            r.map(axum::body::Body::from)
        })
}

/// The page itself is part of the published app and contains no secrets.
async fn page(State(server): State<Server>, uri: Uri) -> Response {
    let path = match uri.path() {
        // Without the parameter this would open the editor.
        "/" if uri.query() == Some("live") => "index.html",
        "/" | "/index.html" => return StatusCode::NOT_FOUND.into_response(),
        other => other.trim_start_matches('/'),
    };
    let Some(File { data, mime }) = (server.hub.page)(path) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let headers = [
        (header::CONTENT_TYPE, HeaderValue::from_str(&mime)),
        (header::CONTENT_SECURITY_POLICY, Ok(HeaderValue::from_static(PAGE_POLICY))),
    ]
    .map(|(name, value)| (name, value.unwrap_or(HeaderValue::from_static("text/plain"))));
    (headers, data).into_response()
}

/// A page from the internet can point its own name at this computer. The name
/// it then sends gives it away.
async fn local_only(request: Request, next: Next) -> Response {
    let host = request.headers().get(header::HOST).and_then(|v| v.to_str().ok());
    let name = host.map(|h| h.rsplit_once(':').map_or(h, |(name, _)| name));
    if !matches!(name, Some("127.0.0.1" | "localhost")) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    headers.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

struct Running {
    port: u16,
    stop: CancellationToken,
    task: tokio::task::JoinHandle<()>,
}

impl Running {
    async fn start(hub: Arc<Hub>, port: u16) -> std::io::Result<Self> {
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await?;
        let port = listener.local_addr()?.port();
        let stop = CancellationToken::new();
        let app = Router::new()
            .route("/ws", get(connect))
            .route("/api/{command}", get(api).post(api))
            .route("/files/{name}", get(file))
            .fallback(get(page))
            .layer(from_fn(local_only))
            .with_state(Server { hub, stop: stop.clone(), open: Arc::default() });
        let signal = stop.clone();
        let task = tokio::spawn(async move {
            let _ = axum::serve(listener, app)
                .with_graceful_shutdown(async move { signal.cancelled().await })
                .await;
        });
        Ok(Self { port, stop, task })
    }

    async fn stop(mut self) {
        self.stop.cancel();
        if tokio::time::timeout(Duration::from_secs(1), &mut self.task).await.is_err() {
            self.task.abort();
        }
    }
}

pub struct Live {
    store: PathBuf,
    hub: Arc<Hub>,
    /// Also serializes starting and stopping.
    running: tokio::sync::Mutex<Option<Running>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    enabled: bool,
    running: bool,
    port: u16,
    has_view_key: bool,
    has_control_key: bool,
    viewers: usize,
    controllers: usize,
}

impl Live {
    pub fn new(store: PathBuf, app: AppHandle) -> Self {
        // A missing or damaged file means the safe state.
        let settings = std::fs::read(&store)
            .ok()
            .and_then(|data| serde_json::from_slice(&data).ok())
            .unwrap_or_default();
        let (commands, pages, files) = (app.clone(), app.clone(), app);
        let hub = Hub {
            settings: Mutex::new(settings),
            shown: watch::Sender::default(),
            status: watch::Sender::new(IDLE.into()),
            keys: watch::Sender::default(),
            viewers: AtomicUsize::new(0),
            controllers: AtomicUsize::new(0),
            command: Box::new(move |command| {
                let _ = commands.emit_to("main", "live", command);
            }),
            page: Box::new(move |path| {
                let asset = pages.asset_resolver().get(path.to_owned())?;
                Some(File { data: asset.bytes, mime: asset.mime_type })
            }),
            asset: Box::new(move |name, range| files.state::<Media>().share(name, range)),
        };
        Self { store, hub: Arc::new(hub), running: tokio::sync::Mutex::new(None) }
    }

    fn change<T>(&self, change: impl FnOnce(&mut Settings) -> T) -> Result<T> {
        let mut settings = lock(&self.hub.settings);
        let mut next = settings.clone();
        let result = change(&mut next);
        save(&next, &self.store)?;
        *settings = next;
        Ok(result)
    }

    /// Brings the server in line with the settings.
    async fn apply(&self) -> Result<()> {
        let (enabled, port) = {
            let settings = lock(&self.hub.settings);
            (settings.enabled, settings.port)
        };
        let mut running = self.running.lock().await;
        if enabled && running.as_ref().is_some_and(|r| r.port == port) {
            return Ok(());
        }
        if let Some(old) = running.take() {
            old.stop().await;
        }
        if enabled {
            *running = Some(Running::start(self.hub.clone(), port).await?);
        }
        Ok(())
    }

    async fn status(&self) -> Status {
        let running = self.running.lock().await.is_some();
        let settings = lock(&self.hub.settings);
        Status {
            enabled: settings.enabled,
            running,
            port: settings.port,
            has_view_key: settings.view_hash.is_some(),
            has_control_key: settings.control_hash.is_some(),
            viewers: self.hub.viewers.load(Ordering::Relaxed),
            controllers: self.hub.controllers.load(Ordering::Relaxed),
        }
    }
}

type Shared<'a> = tauri::State<'a, Live>;

/// The page asks for this once it is ready to carry out commands.
#[tauri::command]
pub async fn live_ready(live: Shared<'_>) -> Result<Status> {
    // For example, the port is taken. The status shows that nothing runs.
    let _ = live.apply().await;
    Ok(live.status().await)
}

#[tauri::command]
pub async fn live_status(live: Shared<'_>) -> Result<Status> {
    Ok(live.status().await)
}

#[tauri::command]
pub async fn live_configure(live: Shared<'_>, enabled: bool, port: u16) -> Result<Status> {
    if port < 1024 {
        return Err(Error::BadRequest);
    }
    live.change(|s| {
        s.enabled = enabled;
        s.port = port;
    })?;
    live.apply().await?;
    Ok(live.status().await)
}

/// Replaces the key. Whoever uses the old one is disconnected.
#[tauri::command]
pub async fn live_create_key(live: Shared<'_>, role: Role) -> Result<String> {
    let key = format!("plana_{}", random_hex::<32>()?);
    live.change(|s| *s.slot(role) = Some(hash(&key)))?;
    live.hub.keys.send_replace(());
    Ok(key)
}

/// A picture of the presentation. Its name is checked against the content.
#[tauri::command(async)]
pub fn live_picture(
    media: tauri::State<'_, Media>,
    request: tauri::ipc::Request<'_>,
) -> Result<()> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else { return Err(Error::BadRequest) };
    let name = request.headers().get("name").and_then(|v| v.to_str().ok());
    media.keep_picture(name.ok_or(Error::BadRequest)?, data)
}

/// Begins a presentation, or ends it with null. Like `live_cue` not async, so that
/// the messages stay in order.
#[tauri::command]
pub fn live_document(live: Shared<'_>, document: Option<String>) {
    live.hub.shown.send_modify(|s| {
        *s = Shown { count: s.count + 1, document: document.map(Into::into), cue: None };
    });
}

/// What is on the screen now, for viewers, and a summary of it for controllers.
#[tauri::command]
pub fn live_cue(live: Shared<'_>, cue: Option<String>, status: Option<String>) {
    if let Some(cue) = cue {
        live.hub.shown.send_modify(|s| s.cue = Some(cue.into()));
    }
    live.hub.status.send_replace(status.map_or(IDLE.into(), Into::into));
}

#[cfg(test)]
mod tests {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    use super::*;

    async fn start() -> (Running, Arc<Mutex<Vec<Command>>>) {
        let settings = Settings {
            view_hash: Some(hash("look")),
            control_hash: Some(hash("steer")),
            ..Settings::default()
        };
        let commands: Arc<Mutex<Vec<Command>>> = Arc::default();
        let log = commands.clone();
        let hub = Hub {
            settings: Mutex::new(settings),
            shown: watch::Sender::default(),
            status: watch::Sender::new(IDLE.into()),
            keys: watch::Sender::default(),
            viewers: AtomicUsize::new(0),
            controllers: AtomicUsize::new(0),
            command: Box::new(move |c| lock(&log).push(c)),
            page: Box::new(|path| {
                (path == "index.html")
                    .then(|| File { data: b"page".into(), mime: "text/html".into() })
            }),
            asset: Box::new(|name, _| Response::new(name.into())),
        };
        (Running::start(Arc::new(hub), 0).await.unwrap(), commands)
    }

    async fn ask(port: u16, line: &str, headers: &str) -> String {
        let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        let request = format!("{line} HTTP/1.1\r\nConnection: close\r\n{headers}\r\n");
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).await.unwrap();
        answer
    }

    const HOST: &str = "Host: 127.0.0.1:6241\r\n";

    #[tokio::test]
    async fn carries_out_commands_only_with_the_right_key() {
        let (running, commands) = start().await;
        let port = running.port;
        for line in [
            "GET /api/next",
            "GET /api/next?key=",
            "GET /api/next?key=look",
            "POST /api/next?key=x",
        ] {
            assert!(ask(port, line, HOST).await.starts_with("HTTP/1.1 401"), "{line}");
        }
        assert!(ask(port, "HEAD /api/next?key=steer", HOST).await.starts_with("HTTP/1.1 204"));
        assert!(lock(&commands).is_empty());

        assert!(ask(port, "GET /api/next?key=steer", HOST).await.starts_with("HTTP/1.1 200"));
        let bearer = format!("{HOST}Authorization: Bearer steer\r\nContent-Length: 0\r\n");
        assert!(ask(port, "POST /api/goTo?number=3", &bearer).await.starts_with("HTTP/1.1 200"));
        assert_eq!(*lock(&commands), [Command::Next, Command::GoTo { number: 3 }]);

        for line in [
            "GET /api/quit?key=steer",
            "GET /api/choose?key=steer",
            "GET /api/choose?number=-1&key=steer",
        ] {
            assert!(ask(port, line, HOST).await.starts_with("HTTP/1.1 404"), "{line}");
        }
        assert!(ask(port, "GET /api/status?key=steer", HOST).await.ends_with(IDLE));
        assert_eq!(lock(&commands).len(), 2);
        running.stop().await;
    }

    #[tokio::test]
    async fn lets_no_foreign_page_open_a_socket() {
        let (running, _) = start().await;
        let status = async |origin: &str| {
            let request = format!(
                "GET /ws HTTP/1.1\r\n{HOST}Connection: Upgrade\r\nUpgrade: websocket\r\n\
                 Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n{origin}\r\n"
            );
            let mut stream =
                tokio::net::TcpStream::connect(("127.0.0.1", running.port)).await.unwrap();
            stream.write_all(request.as_bytes()).await.unwrap();
            let mut start = [0; 12];
            stream.read_exact(&mut start).await.unwrap();
            String::from_utf8_lossy(&start[9..]).into_owned()
        };
        assert_eq!(status("").await, "101");
        assert_eq!(status("Origin: http://127.0.0.1:6241\r\n").await, "101");
        for origin in
            ["https://example.com", "http://127.0.0.1:8000", "http://localhost:6241", "null"]
        {
            assert_eq!(status(&format!("Origin: {origin}\r\n")).await, "403", "{origin}");
        }
        running.stop().await;
    }

    #[tokio::test]
    async fn serves_the_page_but_keeps_files_and_other_names_out() {
        let (running, _) = start().await;
        let port = running.port;
        let answer = ask(port, "GET /?live", HOST).await;
        assert!(answer.starts_with("HTTP/1.1 200") && answer.ends_with("page"));
        assert!(answer.contains("content-security-policy: default-src 'none'"));
        for line in ["GET /", "GET /index.html", "GET /?presenter=1", "GET /missing.js"] {
            assert!(ask(port, line, HOST).await.starts_with("HTTP/1.1 404"), "{line}");
        }
        assert!(ask(port, "GET /files/a.png?key=steer", HOST).await.starts_with("HTTP/1.1 401"));
        assert!(ask(port, "GET /files/a.png?key=look", HOST).await.ends_with("a.png"));
        for host in ["Host: example.com\r\n", "Host: 127.0.0.1.example.com:6241\r\n", "Host: \r\n"]
        {
            assert!(ask(port, "GET /?live", host).await.starts_with("HTTP/1.1 403"), "{host}");
        }
        running.stop().await;
        assert!(tokio::net::TcpStream::connect(("127.0.0.1", port)).await.is_err());
    }
}
