//! OpenAPI 3.1 document builder with the `x-mcp-tools` extension.
//!
//! Matches the shape of `browser-qa-mcp`'s `/openapi.json`: every service document
//! describes `/healthz`, `/openapi.json` and `/mcp`, plus any service-specific REST
//! paths, and carries the MCP tool schemas in `x-mcp-tools`.

use rmcp::model::Tool;
use serde_json::{json, Map, Value};

/// Build the OpenAPI document for a service.
///
/// `extra_paths` is a JSON object of additional OpenAPI path items (e.g. `/v1/leases`).
pub fn build_openapi(
    name: &str,
    version: &str,
    description: &str,
    public_base_url: &str,
    tools: &[Tool],
    extra_paths: Value,
) -> Value {
    let tool_docs: Vec<Value> = tools
        .iter()
        .map(|t| {
            let mut m = Map::new();
            m.insert("name".into(), Value::String(t.name.to_string()));
            m.insert(
                "description".into(),
                Value::String(t.description.as_deref().unwrap_or_default().to_string()),
            );
            m.insert(
                "inputSchema".into(),
                Value::Object((*t.input_schema).clone()),
            );
            Value::Object(m)
        })
        .collect();

    let mut paths = Map::new();
    paths.insert(
        "/healthz".into(),
        json!({
            "get": {
                "summary": "Liveness probe (the only unauthenticated path)",
                "security": [],
                "responses": {
                    "200": {
                        "description": "Service is alive",
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "properties": {
                                        "status": { "type": "string", "const": "ok" },
                                        "version": { "type": "string" },
                                        "uptime_s": { "type": "number" }
                                    },
                                    "required": ["status", "version"]
                                }
                            }
                        }
                    }
                }
            }
        }),
    );
    paths.insert(
        "/openapi.json".into(),
        json!({
            "get": {
                "summary": "This OpenAPI document (bearer token required)",
                "responses": {
                    "200": { "description": "OpenAPI 3.1 document" },
                    "401": { "description": "Missing or invalid token" }
                }
            }
        }),
    );
    paths.insert(
        "/mcp".into(),
        json!({
            "post": {
                "summary": "MCP Streamable HTTP endpoint (stateless, JSON-RPC 2.0)",
                "description": "Send JSON-RPC 2.0 requests: initialize, tools/list, tools/call, ping. Responses are application/json. Describe the tools via tools/list or see x-mcp-tools below.",
                "requestBody": {
                    "required": true,
                    "content": {
                        "application/json": {
                            "schema": { "type": "object", "description": "A JSON-RPC 2.0 request object" }
                        }
                    }
                },
                "responses": {
                    "200": { "description": "JSON-RPC 2.0 response (success or JSON-RPC error)" },
                    "401": { "description": "Missing or invalid bearer token" }
                }
            },
            "get": {
                "summary": "Not allowed (405) — this server is stateless and does not open SSE streams",
                "responses": { "401": { "description": "Unauthorized" }, "405": { "description": "Method not allowed" } }
            },
            "delete": {
                "summary": "Not allowed (405) — no server-side sessions to terminate",
                "responses": { "401": { "description": "Unauthorized" }, "405": { "description": "Method not allowed" } }
            }
        }),
    );

    if let Some(extra) = extra_paths.as_object() {
        for (path, item) in extra {
            paths.insert(path.clone(), item.clone());
        }
    }

    json!({
        "openapi": "3.1.0",
        "info": {
            "title": name,
            "version": version,
            "description": description,
            "license": { "name": "MIT" }
        },
        "servers": [{ "url": public_base_url, "description": "LAN (homeserver)" }],
        "security": [{ "bearerAuth": [] }],
        "components": {
            "securitySchemes": {
                "bearerAuth": {
                    "type": "http",
                    "scheme": "bearer",
                    "description": "Authorization: Bearer <MCP_TOKEN>"
                }
            }
        },
        "paths": Value::Object(paths),
        "x-mcp-tools": tool_docs
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_document_with_tools_and_paths() {
        let tools = vec![super::super::mcp::tool(
            "help",
            "Return the help text.",
            super::super::mcp::schema(json!({}), &[]),
        )];
        let doc = build_openapi(
            "sample",
            "0.1.0",
            "a sample service",
            "http://192.168.101.252:9999",
            &tools,
            json!({"/v1/things": {"get": {"summary": "list things"}}}),
        );
        assert_eq!(doc["openapi"], "3.1.0");
        assert_eq!(doc["info"]["title"], "sample");
        assert!(doc["paths"]["/healthz"].is_object());
        assert!(doc["paths"]["/mcp"].is_object());
        assert!(doc["paths"]["/v1/things"].is_object());
        let x = doc["x-mcp-tools"].as_array().expect("x-mcp-tools array");
        assert_eq!(x.len(), 1);
        assert_eq!(x[0]["name"], "help");
        assert!(x[0]["inputSchema"].is_object());
    }
}
