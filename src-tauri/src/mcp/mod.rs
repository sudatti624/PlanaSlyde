//! Model Context Protocol server, so that AI applications on this computer can
//! edit the open presentation. Off until the user switches it on.

pub mod relay;
mod server;
mod settings;
mod setup;

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::Mutex;

use crate::error::{Error, Result};
use server::{Hub, Reply, Running, ToolDefinition, lock};
use settings::{Permissions, Settings};

pub struct Mcp {
    store: PathBuf,
    hub: Arc<Hub>,
    /// Also serializes starting and stopping.
    running: Mutex<Option<Running>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientStatus {
    id: String,
    name: String,
    permissions: Permissions,
    last_seen: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    enabled: bool,
    running: bool,
    port: u16,
    clients: Vec<ClientStatus>,
}

#[derive(Serialize)]
pub struct NewToken {
    id: String,
    token: String,
}

impl Mcp {
    pub fn new(store: PathBuf, app: AppHandle) -> Self {
        let hub = Hub::new(Settings::load(&store), move |event| {
            let _ = app.emit_to("main", "mcp", event);
        });
        Self { store, hub, running: Mutex::new(None) }
    }

    fn change<T>(&self, change: impl FnOnce(&mut Settings) -> Result<T>) -> Result<T> {
        let mut settings = lock(&self.hub.settings);
        let mut next = settings.clone();
        let result = change(&mut next)?;
        crate::keys::save(&next, &self.store)?;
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
            self.hub.drop_calls(None);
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
            clients: settings
                .clients
                .iter()
                .map(|c| ClientStatus {
                    id: c.id.clone(),
                    name: c.name.clone(),
                    permissions: c.permissions.clone(),
                    last_seen: self.hub.last_seen(&c.id),
                })
                .collect(),
        }
    }
}

#[tauri::command]
pub async fn mcp_status(mcp: State<'_, Mcp>) -> Result<Status> {
    Ok(mcp.status().await)
}

/// The editor describes its tools once it is ready to carry them out.
#[tauri::command]
pub async fn mcp_ready(mcp: State<'_, Mcp>, tools: Vec<ToolDefinition>) -> Result<Status> {
    mcp.hub.set_tools(tools);
    // For example, the port is taken. The status shows that nothing runs.
    let _ = mcp.apply().await;
    Ok(mcp.status().await)
}

#[tauri::command]
pub async fn mcp_configure(mcp: State<'_, Mcp>, enabled: bool, port: u16) -> Result<Status> {
    if port < 1024 {
        return Err(Error::BadRequest);
    }
    mcp.change(|s| {
        s.enabled = enabled;
        s.port = port;
        Ok(())
    })?;
    mcp.apply().await?;
    Ok(mcp.status().await)
}

#[tauri::command]
pub async fn mcp_add_client(mcp: State<'_, Mcp>, name: String) -> Result<NewToken> {
    mcp.change(|s| s.add_client(&name)).map(|(id, token)| NewToken { id, token })
}

#[tauri::command]
pub async fn mcp_rotate_token(mcp: State<'_, Mcp>, id: String) -> Result<NewToken> {
    let token = mcp.change(|s| s.rotate(&id))?;
    mcp.hub.drop_calls(Some(&id));
    Ok(NewToken { id, token })
}

#[tauri::command]
pub async fn mcp_remove_client(mcp: State<'_, Mcp>, id: String) -> Result<Status> {
    mcp.change(|s| {
        s.clients.retain(|c| c.id != id);
        Ok(())
    })?;
    mcp.hub.drop_calls(Some(&id));
    Ok(mcp.status().await)
}

#[tauri::command]
pub async fn mcp_set_permissions(
    mcp: State<'_, Mcp>,
    id: String,
    permissions: Permissions,
) -> Result<Status> {
    mcp.change(|s| {
        s.client_mut(&id)?.permissions = permissions;
        Ok(())
    })?;
    Ok(mcp.status().await)
}

#[tauri::command]
pub async fn mcp_reply(mcp: State<'_, Mcp>, id: u64, reply: Reply) -> Result<()> {
    mcp.hub.reply(id, reply);
    Ok(())
}

/// Checks that the server answers, and that it refuses a call without a token.
#[derive(Serialize)]
pub struct Setup {
    program: String,
    file: Option<String>,
}

#[tauri::command]
pub fn mcp_setup(client: String) -> Result<Setup> {
    let program = std::env::current_exe()?.to_string_lossy().into_owned();
    let file = setup::file(&client).map(|f| f.to_string_lossy().into_owned());
    Ok(Setup { program, file })
}

#[tauri::command(async)]
pub fn mcp_install(mcp: State<'_, Mcp>, client: String, token: String) -> Result<()> {
    let port = {
        let settings = lock(&mcp.hub.settings);
        settings.authenticate(&token).ok_or(Error::BadRequest)?;
        settings.port
    };
    setup::install(&client, port, &token).map(|_| ())
}

#[tauri::command]
pub async fn mcp_test(mcp: State<'_, Mcp>) -> Result<bool> {
    let Some(port) = mcp.running.lock().await.as_ref().map(|r| r.port) else { return Ok(false) };
    let check = async {
        let head = request(port, "").await?;
        std::io::Result::Ok(head.starts_with("HTTP/1.1 401"))
    };
    Ok(matches!(tokio::time::timeout(Duration::from_secs(3), check).await, Ok(Ok(true))))
}

async fn request(port: u16, headers: &str) -> std::io::Result<String> {
    exchange(port, headers, "{}").await
}

async fn exchange(port: u16, headers: &str, body: &str) -> std::io::Result<String> {
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await?;
    let host = if headers.contains("Host:") { "" } else { "Host: 127.0.0.1\r\n" };
    let head = format!(
        "POST /mcp HTTP/1.1\r\n{host}Connection: close\r\nContent-Type: application/json\r\n\
         Accept: application/json, text/event-stream\r\nContent-Length: {}\r\n{headers}\r\n",
        body.len()
    );
    stream.write_all(head.as_bytes()).await?;
    stream.write_all(body.as_bytes()).await?;
    let mut answer = Vec::new();
    stream.read_to_end(&mut answer).await?;
    Ok(String::from_utf8_lossy(&answer).into_owned())
}

#[cfg(test)]
mod tests {
    use std::sync::OnceLock;

    use serde_json::{Value, json};

    use super::server::{Call, Event};
    use super::settings::{Level, Permission};
    use super::*;

    struct Server {
        hub: Arc<Hub>,
        running: Running,
        auth: String,
        id: String,
        events: Arc<std::sync::Mutex<Vec<Event>>>,
    }

    /// Answers every call that needs no permission with its own arguments.
    async fn start() -> Server {
        let mut settings = Settings::default();
        let (id, token) = settings.add_client("Test").unwrap();
        settings.client_mut(&id).unwrap().permissions.insert(Permission::Flow, Level::Deny);
        let events = Arc::new(std::sync::Mutex::new(Vec::new()));
        let answering: Arc<OnceLock<Arc<Hub>>> = Arc::default();
        let hub = Hub::new(settings, {
            let (events, answering) = (events.clone(), answering.clone());
            move |event| {
                lock(&events).push(event.clone());
                if let (Event::Call(Call { id, arguments, ask: false, .. }), Some(hub)) =
                    (event, answering.get().cloned())
                {
                    tokio::spawn(async move {
                        hub.reply(id, Reply::Result { value: json!(arguments), image: None });
                    });
                }
            }
        });
        let _ = answering.set(hub.clone());
        let tool = |name: &str, permission: &str| {
            json!({ "name": name, "title": name, "description": name, "permission": permission,
                "readOnly": true, "destructive": false,
                "inputSchema": { "type": "object" }, "outputSchema": { "type": "object" } })
        };
        let addressed = |mut tool: Value, resource: &str| {
            tool["resource"] = json!(resource);
            tool
        };
        hub.set_tools(
            serde_json::from_value(json!([
                tool("look", "read"),
                tool("link", "flow"),
                tool("drop", "deleteSlides"),
                addressed(tool("one", "read"), "planaslyde://slides/{slideId}"),
                addressed(tool("all", "read"), "planaslyde://project"),
                addressed(tool("ways", "flow"), "planaslyde://flow")
            ]))
            .unwrap(),
        );
        let running = Running::start(hub.clone(), 0).await.unwrap();
        Server { hub, running, auth: format!("Authorization: Bearer {token}\r\n"), id, events }
    }

    impl Server {
        async fn rpc(&self, method: &str, params: Value) -> Value {
            let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
            let headers = format!("{}MCP-Protocol-Version: 2025-11-25\r\n", self.auth);
            let answer = exchange(self.running.port, &headers, &body.to_string()).await.unwrap();
            assert!(answer.starts_with("HTTP/1.1 200"), "{answer}");
            let (start, end) = (answer.find('{').unwrap(), answer.rfind('}').unwrap());
            serde_json::from_str::<Value>(&answer[start..=end]).unwrap()["result"].clone()
        }
    }

    #[tokio::test]
    async fn refuses_strangers_browsers_and_foreign_hosts() {
        let s = start().await;
        let status =
            async |headers: &str| request(s.running.port, headers).await.unwrap()[9..12].to_owned();
        assert_eq!(status("").await, "401");
        assert_eq!(status("Authorization: Bearer plana_wrong\r\n").await, "401");
        assert_eq!(status("Origin: https://example.com\r\n").await, "403");
        assert_eq!(status(&format!("{}Origin: http://localhost\r\n", s.auth)).await, "403");
        assert_eq!(status(&format!("Host: example.com\r\n{}", s.auth)).await, "403");
        lock(&s.hub.settings).rotate(&s.id).unwrap();
        assert_eq!(status(&s.auth).await, "401");
    }

    #[tokio::test]
    async fn offers_and_runs_only_permitted_tools() {
        let s = start().await;
        let hello = json!({ "protocolVersion": "2025-11-25", "capabilities": {},
            "clientInfo": { "name": "t", "version": "1" } });
        assert_eq!(s.rpc("initialize", hello).await["serverInfo"]["name"], "planaslyde");
        let tools = s.rpc("tools/list", json!({})).await;
        let names: Vec<_> = tools["tools"].as_array().unwrap().iter().map(|t| &t["name"]).collect();
        assert_eq!(names, ["look", "drop", "one", "all"]);

        let args = json!({ "text": "日本語" });
        let result = s.rpc("tools/call", json!({ "name": "look", "arguments": args })).await;
        assert_eq!(result["structuredContent"], args);
        let denied = s.rpc("tools/call", json!({ "name": "link", "arguments": {} })).await;
        assert_eq!(denied["isError"], true);
        assert_eq!(lock(&s.events).len(), 1);
    }

    #[tokio::test]
    async fn waits_for_the_user_and_ends_calls_on_disconnect() {
        let s = Arc::new(start().await);
        let call = tokio::spawn({
            let s = s.clone();
            async move { s.rpc("tools/call", json!({ "name": "drop", "arguments": {} })).await }
        });
        while lock(&s.events).is_empty() {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        assert!(matches!(&lock(&s.events)[0], Event::Call(c) if c.ask));
        assert!(!call.is_finished());
        s.hub.drop_calls(Some(&s.id));
        assert_eq!(call.await.unwrap()["isError"], true);
        assert!(matches!(&lock(&s.events)[1], Event::Cancel { .. }));
    }

    #[tokio::test]
    async fn offers_results_as_resources() {
        let s = start().await;
        let list = s.rpc("resources/list", json!({})).await;
        // The connection may not read the flow.
        assert_eq!(list["resources"].as_array().unwrap().len(), 1);
        assert_eq!(list["resources"][0]["uri"], "planaslyde://project");
        let templates = s.rpc("resources/templates/list", json!({})).await;
        assert_eq!(
            templates["resourceTemplates"][0]["uriTemplate"],
            "planaslyde://slides/{slideId}"
        );
        let read = |uri: &str| s.rpc("resources/read", json!({ "uri": uri }));
        let text = read("planaslyde://slides/abc").await["contents"][0]["text"].clone();
        assert_eq!(text, r#"{"slideId":"abc"}"#);
        for missing in ["planaslyde://flow", "planaslyde://slides/", "planaslyde://slides/a/b"] {
            assert_eq!(read(missing).await, Value::Null, "{missing}");
        }
        s.running.stop().await;
    }

    #[tokio::test]
    async fn relays_standard_input() {
        let s = start().await;
        let token = s.auth.trim().rsplit(' ').next().unwrap().to_owned();
        let hello = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
            "protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": { "name": "t", "version": "1" } } });
        let ready = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" });
        let call = json!({ "jsonrpc": "2.0", "id": "x", "method": "tools/call",
            "params": { "name": "look", "arguments": { "a": "é" } } });
        let answers = relay::tests::talk(s.running.port, &token, &[hello, ready, call]).await;
        assert_eq!(answers.len(), 2, "{answers:?}");
        assert_eq!(answers[0]["result"]["serverInfo"]["name"], "planaslyde");
        assert_eq!(answers[1]["id"], "x");
        assert_eq!(answers[1]["result"]["structuredContent"], json!({ "a": "é" }));
        let ask = json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" });
        let refused = relay::tests::talk(s.running.port, "wrong", &[ask]).await;
        assert!(refused[0]["error"]["message"].as_str().unwrap().contains("set it up again"));
        s.running.stop().await;
    }

    #[tokio::test]
    async fn frees_the_port_when_stopped() {
        let s = start().await;
        let port = s.running.port;
        s.running.stop().await;
        assert!(request(port, "").await.is_err());
        Running::start(s.hub, port).await.unwrap().stop().await;
    }

    #[test]
    fn stores_no_tokens_and_starts_disabled() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mcp.json");
        assert!(!Settings::load(&path).enabled);
        let mut settings = Settings::default();
        let (id, token) = settings.add_client(" Claude Code ").unwrap();
        assert!(settings.add_client(" ").is_err());
        crate::keys::save(&settings, &path).unwrap();
        assert!(!std::fs::read_to_string(&path).unwrap().contains(&token));
        let loaded = Settings::load(&path);
        assert_eq!(loaded.authenticate(&token).unwrap().id, id);
        assert_eq!(loaded.clients[0].name, "Claude Code");
        std::fs::write(&path, "broken").unwrap();
        assert!(!Settings::load(&path).enabled);
    }
}
