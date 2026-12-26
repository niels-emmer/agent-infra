//! agent-infra-kit — shared scaffold for the agent-infra MCP services.
//!
//! Every service in the suite (claimd, atlas, keyward, signalhub, blackbox) uses these
//! building blocks so the HTTP surface, auth, logging, OpenAPI and SQLite handling stay
//! identical. See `docs/CONVENTIONS.md` in the suite repo.
//!
//! Modules:
//! - [`token`] — bearer token loading (`MCP_TOKEN_FILE` wins over `MCP_TOKEN`, fail-closed),
//!   constant-time comparison and Authorization header parsing.
//! - [`http`] — health JSON, security headers, 401 helper, rmcp streamable config,
//!   graceful shutdown.
//! - [`mcp`] — rmcp tool/result helpers and the `RequestAuth` request extension.
//! - [`args`] — JSON-schema-style argument parsing helpers for tool handlers.
//! - [`openapi`] — OpenAPI 3.1 document builder with `x-mcp-tools`.
//! - [`sqlite`] — small rusqlite wrapper (WAL, foreign keys, migrations).
//! - [`cli`] — JSON logging, env helpers and the loopback healthcheck probe.
//! - [`mcp_client`] (feature `client`) — minimal Streamable-HTTP MCP client.
//! - [`simple_http`] — dependency-free blocking HTTP JSON client for CLI subcommands.

pub mod args;
pub mod cli;
pub mod http;
pub mod mcp;
#[cfg(feature = "client")]
pub mod mcp_client;
pub mod openapi;
pub mod simple_http;
pub mod sqlite;
pub mod token;
