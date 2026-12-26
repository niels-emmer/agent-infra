# agent-infra-kit

Shared Rust scaffold for the [`agent-infra`](https://github.com/niels-emmer/agent-infra) MCP services. Pinned by git tag.

```toml
agent-infra-kit = { git = "https://github.com/niels-emmer/agent-infra", tag = "kit-v0.1.1" }
# Keyward also enables the optional MCP client:
# agent-infra-kit = { git = "...", tag = "kit-v0.1.1", features = ["client"] }
```

## Modules

| Module | What it provides |
| --- | --- |
| `token` | `load_token()` — `MCP_TOKEN_FILE` wins over `MCP_TOKEN`, fail-closed, min 16 chars; `validate_token`, `bearer_from_headers`, `token_matches` (constant-time), `authorized`. |
| `http` | `health_json(version, uptime)`, `unauthorized()`, `authorized(headers, expected)`, `security_headers` middleware, `streamable_config(allowed_hosts)` (rmcp stateless JSON config), `shutdown_signal()`. |
| `mcp` | `RequestAuth(principal)` extension, `ok_json`, `err_json`, `tool(name, desc, schema)`, `schema(props, required)`, `auth_of(ctx)`. |
| `args` | `require_str`, `opt_str`, `require_u64`, `opt_u64`, `opt_bool`, `opt_string_list` (typed errors). |
| `openapi` | `build_openapi(name, version, description, public_base_url, &tools, extra_paths)` → OpenAPI 3.1 + `x-mcp-tools`. |
| `sqlite` | `Db::open(path)` (WAL/foreign keys/busy timeout), `Db::with(|conn| …)`, `Db::migrate(&[…])`, `Db::integrity_check()`. |
| `simple_http` | `request(method, url, token, body)` — blocking plain-HTTP JSON client (LAN) for CLI subcommands; returns `{status, body, text}`. |
| `cli` | `init_logging(filter)` (JSON logs), `env_or`, `port`, `bind_host`, `public_base_url`, `healthcheck(port)` (loopback `/healthz`), `now_epoch`, `now_rfc3339`. |
| `mcp_client` (feature `client`) | `McpClient::new(url, token)`, `.initialize()`, `.list_tools()`, `.call_tool(name, args)` over Streamable HTTP (JSON or SSE). |

## Usage sketch (service `main.rs`)

```rust
let token = agent_infra_kit::token::load_token()?;          // fail-closed
agent_infra_kit::cli::init_logging("claimd=info");

let http_cfg = agent_infra_kit::http::streamable_config(&[]);
let service = StreamableHttpService::new(move || Ok(MyServer::new(state.clone())),
    std::sync::Arc::new(LocalSessionManager::default()), http_cfg);

let app = Router::new()
    .route("/healthz", get(health))
    .route("/openapi.json", get(openapi))
    .route("/mcp", axum::routing::any(mcp_handler))
    .layer(axum::middleware::from_fn(agent_infra_kit::http::security_headers));
```

See any service repo's `src/main.rs` for the complete, shared wiring (auth gate → `RequestAuth` → `StreamableHttpService`).

## Tests

```sh
cargo test
cargo check --all-features
```
