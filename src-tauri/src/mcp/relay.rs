//! For AI applications that can only start a program and talk to it through its
//! input and output. Started as `planaslyde.exe --mcp-stdio`, it opens no window
//! and hands every message on to the running app. The app checks token and
//! permissions as for everybody else.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};

use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::net::TcpStream;

use super::server::lock;
use super::settings::Settings;

pub const FLAG: &str = "--mcp-stdio";
const NOT_RUNNING: &str = "PlanaSlyde is not reachable. Ask the user to start PlanaSlyde and to switch on the connection to AI applications in its settings.";
const BAD_TOKEN: &str = "PlanaSlyde does not know this connection. Ask the user to set it up again in the settings of PlanaSlyde.";
/// The app itself allows less for what it receives.
const MAX_ANSWER: u64 = 64 << 20;

struct Relay {
    port: u16,
    token: String,
    /// What the client agreed on in the beginning. Newer clients say it in every message.
    version: Mutex<Option<String>>,
}

fn error(id: &Value, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32000, "message": message } })
}

/// Only what can stand in a header.
fn header(name: &str, value: Option<&str>) -> String {
    match value {
        Some(v) if !v.is_empty() && v.bytes().all(|b| (0x20..0x7f).contains(&b)) => {
            format!("{name}: {v}\r\n")
        }
        _ => String::new(),
    }
}

impl Relay {
    fn head(&self, message: &Value, length: usize) -> String {
        let params = &message["params"];
        let known = lock(&self.version).clone();
        let version = params["_meta"]["io.modelcontextprotocol/protocolVersion"]
            .as_str()
            .or(known.as_deref());
        let name = params["name"].as_str().or(params["uri"].as_str());
        format!(
            "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\
             Content-Type: application/json\r\nAccept: application/json, text/event-stream\r\n\
             Content-Length: {length}\r\n{}{}{}{}\r\n",
            self.port,
            header("Authorization", Some(&format!("Bearer {}", self.token))),
            header("MCP-Protocol-Version", version),
            header("Mcp-Method", message["method"].as_str()),
            header("Mcp-Name", name),
        )
    }

    /// The answer of the app, if there is one.
    async fn send(&self, message: &Value) -> Result<Option<Value>, &'static str> {
        let body = message.to_string();
        let mut stream =
            TcpStream::connect(("127.0.0.1", self.port)).await.map_err(|_| NOT_RUNNING)?;
        let mut answer = Vec::new();
        let exchange = async {
            stream.write_all(self.head(message, body.len()).as_bytes()).await?;
            stream.write_all(body.as_bytes()).await?;
            stream.take(MAX_ANSWER).read_to_end(&mut answer).await
        };
        exchange.await.map_err(|_| NOT_RUNNING)?;
        let end = answer.windows(4).position(|w| w == b"\r\n\r\n").ok_or(NOT_RUNNING)?;
        let status = answer.get(9..12).unwrap_or_default();
        if status == b"401" {
            return Err(BAD_TOKEN);
        }
        // Errors of the protocol have a body as well.
        match serde_json::from_slice::<Value>(&answer[end + 4..]) {
            Ok(value) if value.is_object() => {
                if let Some(version) = value["result"]["protocolVersion"].as_str() {
                    *lock(&self.version) = Some(version.to_owned());
                }
                Ok(Some(value))
            }
            _ if status == b"202" => Ok(None),
            _ => Err("PlanaSlyde could not read the message."),
        }
    }
}

async fn write(output: &tokio::sync::Mutex<impl AsyncWrite + Unpin>, message: &Value) {
    let mut line = message.to_string();
    line.push('\n');
    let mut output = output.lock().await;
    if output.write_all(line.as_bytes()).await.is_ok() {
        let _ = output.flush().await;
    }
}

async fn relay(
    port: u16,
    token: String,
    input: impl tokio::io::AsyncRead + Unpin,
    output: impl AsyncWrite + Unpin + Send + 'static,
) {
    let relay = Arc::new(Relay { port, token, version: Mutex::new(None) });
    let output = Arc::new(tokio::sync::Mutex::new(output));
    let mut running: HashMap<String, tokio::task::JoinHandle<()>> = HashMap::new();
    let mut lines = BufReader::new(input).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        if line.trim().is_empty() {
            continue;
        }
        let Ok(message) = serde_json::from_str::<Value>(&line) else {
            let answer = json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "This is not JSON." } });
            write(&output, &answer).await;
            continue;
        };
        running.retain(|_, task| !task.is_finished());
        // The app notices the closed connection and takes its question to the user back.
        if message["method"] == "notifications/cancelled" {
            if let Some(task) = running.remove(&message["params"]["requestId"].to_string()) {
                task.abort();
            }
            continue;
        }
        let id = message.get("id").cloned();
        let first = message["method"] == "initialize";
        let (relay, output) = (relay.clone(), output.clone());
        let key = id.as_ref().map(Value::to_string);
        let task = tokio::spawn(async move {
            match (relay.send(&message).await, id) {
                (Ok(Some(answer)), _) => write(&output, &answer).await,
                (Err(text), Some(id)) => write(&output, &error(&id, text)).await,
                _ => {}
            }
        });
        // Later messages need the version that this one brings.
        if first {
            let _ = task.await;
        } else if let Some(key) = key {
            running.insert(key, task);
        }
    }
    // The other side may close its end before it has read all the answers.
    for (_, task) in running {
        let _ = task.await;
    }
}

/// Runs until the AI application closes the input.
pub fn run(store: &Path) {
    let port = std::env::var("PLANASLYDE_PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or_else(|| Settings::load(store).port);
    let token = std::env::var("PLANASLYDE_TOKEN").unwrap_or_default();
    if let Ok(runtime) = tokio::runtime::Builder::new_current_thread().enable_all().build() {
        runtime.block_on(relay(port, token, tokio::io::stdin(), tokio::io::stdout()));
        // A read of the input that is still open must not keep the program alive.
        runtime.shutdown_background();
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// Sends lines through a relay and collects what comes back.
    pub async fn talk(port: u16, token: &str, lines: &[Value]) -> Vec<Value> {
        let input = lines.iter().map(|l| format!("{l}\n")).collect::<String>();
        let (mut mine, theirs) = tokio::io::duplex(1 << 20);
        relay(port, token.to_owned(), input.as_bytes(), theirs).await;
        let mut text = String::new();
        mine.read_to_string(&mut text).await.unwrap();
        text.lines().map(|l| serde_json::from_str(l).unwrap()).collect()
    }

    #[tokio::test]
    async fn explains_when_the_app_is_not_running() {
        let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let request = json!({ "jsonrpc": "2.0", "id": "a", "method": "tools/list" });
        let note = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" });
        let answers = talk(port, "t", &[request, note]).await;
        assert_eq!(answers, [error(&json!("a"), NOT_RUNNING)]);
    }

    #[test]
    fn keeps_line_breaks_out_of_headers() {
        assert_eq!(header("A", Some("b\r\nC: d")), "");
        assert_eq!(header("A", Some("b")), "A: b\r\n");
    }
}
