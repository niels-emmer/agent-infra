//! Minimal Streamable-HTTP MCP client (feature `client`) used by Keyward and tests.
//!
//! This is deliberately small: `initialize` (once), `tools/list`, `tools/call`. It
//! speaks JSON-RPC 2.0 over `POST <url>` with `Accept: application/json, text/event-stream`
//! and handles both JSON and SSE payloads.

use anyhow::{anyhow, bail, Context, Result};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

#[derive(Clone)]
pub struct McpClient {
    url: String,
    token: String,
    next_id: Arc<AtomicU64>,
    http: reqwest::Client,
}

impl McpClient {
    pub fn new(url: impl Into<String>, token: impl Into<String>) -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .build()
            .unwrap_or_default();
        Self {
            url: url.into(),
            token: token.into(),
            next_id: Arc::new(AtomicU64::new(1)),
            http,
        }
    }

    pub fn url(&self) -> &str {
        &self.url
    }

    fn next_id(&self) -> u64 {
        self.next_id.fetch_add(1, Ordering::SeqCst)
    }

    async fn rpc(&self, method: &str, params: Value) -> Result<Value> {
        let id = self.next_id();
        let body = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params
        });
        let resp = self
            .http
            .post(&self.url)
            .header(
                reqwest::header::AUTHORIZATION,
                format!("Bearer {}", self.token),
            )
            .header(
                reqwest::header::ACCEPT,
                "application/json, text/event-stream",
            )
            .json(&body)
            .send()
            .await
            .with_context(|| format!("POST {}", self.url))?;
        let status = resp.status();
        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();
        let text = resp.text().await?;
        if !status.is_success() {
            bail!(
                "{} {method}: HTTP {status}: {}",
                self.url,
                text.chars().take(200).collect::<String>()
            );
        }
        parse_rpc_payload(&text, &content_type, id)
    }

    async fn notify(&self, method: &str) -> Result<()> {
        let body = json!({ "jsonrpc": "2.0", "method": method });
        let _ = self
            .http
            .post(&self.url)
            .header(
                reqwest::header::AUTHORIZATION,
                format!("Bearer {}", self.token),
            )
            .header(
                reqwest::header::ACCEPT,
                "application/json, text/event-stream",
            )
            .json(&body)
            .send()
            .await?;
        Ok(())
    }

    /// Send `initialize` + `notifications/initialized`. Safe to call repeatedly (stateless).
    pub async fn initialize(&self) -> Result<Value> {
        let response = self
            .rpc(
                "initialize",
                json!({
                    "protocolVersion": "2025-06-18",
                    "capabilities": {},
                    "clientInfo": {
                        "name": "agent-infra-kit",
                        "version": env!("CARGO_PKG_VERSION")
                    }
                }),
            )
            .await?;
        let _ = self.notify("notifications/initialized").await;
        Ok(response)
    }

    /// Call `tools/list` and return its `result` object.
    pub async fn list_tools(&self) -> Result<Value> {
        let response = self.rpc("tools/list", json!({})).await?;
        if let Some(error) = response.get("error") {
            bail!("tools/list failed: {error}");
        }
        response
            .get("result")
            .cloned()
            .ok_or_else(|| anyhow!("tools/list: missing result"))
    }

    /// Call `tools/call` and return its `result` object.
    pub async fn call_tool(&self, name: &str, arguments: Value) -> Result<Value> {
        let response = self
            .rpc(
                "tools/call",
                json!({ "name": name, "arguments": arguments }),
            )
            .await?;
        if let Some(error) = response.get("error") {
            bail!("tools/call {name} failed: {error}");
        }
        response
            .get("result")
            .cloned()
            .ok_or_else(|| anyhow!("tools/call {name}: missing result"))
    }
}

/// Parse a JSON-RPC response from either an `application/json` body or an SSE stream.
fn parse_rpc_payload(text: &str, content_type: &str, id: u64) -> Result<Value> {
    if content_type.contains("application/json") || text.trim_start().starts_with('{') {
        if let Ok(value) = serde_json::from_str::<Value>(text) {
            return Ok(value);
        }
    }
    let mut fallback: Option<Value> = None;
    for line in text.lines() {
        let Some(rest) = line.strip_prefix("data:") else {
            continue;
        };
        let part = rest.trim();
        if !part.starts_with('{') {
            continue;
        }
        if let Ok(value) = serde_json::from_str::<Value>(part) {
            if value.get("id").and_then(Value::as_u64) == Some(id) {
                return Ok(value);
            }
            if fallback.is_none() {
                fallback = Some(value);
            }
        }
    }
    fallback.ok_or_else(|| {
        anyhow!(
            "could not parse JSON-RPC response (content-type {content_type}): {}",
            text.chars().take(200).collect::<String>()
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_plain_json() {
        let body = r#"{"jsonrpc":"2.0","id":3,"result":{"tools":[]}}"#;
        let v = parse_rpc_payload(body, "application/json", 3).expect("json");
        assert!(v["result"]["tools"].is_array());
    }

    #[test]
    fn parses_sse_data_lines() {
        let body =
            "event: message\ndata: {\"jsonrpc\":\"2.0\",\"id\":4,\"result\":{\"ok\":true}}\n\n";
        let v = parse_rpc_payload(body, "text/event-stream", 4).expect("sse");
        assert_eq!(v["result"]["ok"], true);
    }
}
