//! rmcp helpers shared by every service.

use rmcp::model::{CallToolResult, Tool};
use rmcp::service::{RequestContext, RoleServer};
use serde_json::{json, Value};
use std::sync::Arc;

/// Per-request auth context injected by the HTTP layer (`RequestAuth(principal)`).
#[derive(Clone, Debug)]
pub struct RequestAuth(pub String);

/// Successful tool result carrying structured JSON.
pub fn ok_json(value: Value) -> CallToolResult {
    CallToolResult::structured(value)
}

/// Tool result reporting a structured error.
pub fn err_json(message: impl Into<String>) -> CallToolResult {
    CallToolResult::structured_error(json!({ "error": message.into() }))
}

/// Build an rmcp [`Tool`] from a JSON-schema object.
pub fn tool(name: &'static str, description: &'static str, schema: Value) -> Tool {
    let obj = schema.as_object().cloned().unwrap_or_default();
    Tool::new(name, description, Arc::new(obj))
}

/// Build a strict object schema (`additionalProperties: false`).
pub fn schema(properties: Value, required: &[&str]) -> Value {
    json!({
        "type": "object",
        "properties": properties,
        "required": required,
        "additionalProperties": false
    })
}

/// The authenticated principal for this MCP request, read from the request extensions
/// (the HTTP layer inserts [`RequestAuth`] into the axum request before forwarding).
pub fn auth_of(context: &RequestContext<RoleServer>) -> Option<String> {
    if let Some(parts) = context.extensions.get::<http::request::Parts>() {
        if let Some(auth) = parts.extensions.get::<RequestAuth>() {
            return Some(auth.0.clone());
        }
    }
    context
        .extensions
        .get::<RequestAuth>()
        .map(|auth| auth.0.clone())
}
