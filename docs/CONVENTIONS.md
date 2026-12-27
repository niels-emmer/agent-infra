# agent-infra conventions

Every service in the suite follows the same shape. Deviations must be documented in that repo's `docs/decision-log.md` and in its `API.md`.

Placeholders: `server` is your Linux host, `deploy` its deploy user, and `192.0.2.10` / `192.0.2.0/24` are example addresses (RFC 5737 documentation range).

## Identity

| Project | Repo | Port | Token env var | MCP server name / opencode key |
| --- | --- | --- | --- | --- |
| claimd | `niels-emmer/agent-infra-claimd` | 8789 | `CLAIMD_MCP_TOKEN` | `claimd` |
| atlas | `niels-emmer/agent-infra-atlas` | 8790 | `ATLAS_MCP_TOKEN` | `atlas` |
| keyward | `niels-emmer/agent-infra-keyward` | 8791 | `KEYWARD_MCP_TOKEN` | `keyward` |
| signalhub | `niels-emmer/agent-infra-signalhub` | 8792 | `SIGNALHUB_MCP_TOKEN` | `signalhub` |
| blackbox | `niels-emmer/agent-infra-blackbox` | 8793 | `BLACKBOX_MCP_TOKEN` | `blackbox` |
| browser-qa-mcp | `niels-emmer/browser-qa-mcp` | 8788 | `BROWSERQA_MCP_TOKEN` (in `~/.config/opencode/browserqa.env`) | `browser-qa-mcp` |

Binary = project name. Docker image + container = `agent-infra-<name>`. Host deploy dir = `/home/deploy/docker/agent-infra-<name>`. Host port bind = `"${LAN_IP:?set LAN_IP in .env}:${PORT:-<port>}:<port>"` (`LAN_IP` is the host LAN address in `.env`; never `0.0.0.0`).

`browser-qa-mcp` (port 8788) is the **sixth member** of the suite. It predates the suite and is the documented exception: TypeScript/Node + Playwright, no Rust kit, container/image/network named `browser-qa-mcp` / `browser-qa-mcp:latest` / `browser-qa-net` and deploy dir `/home/deploy/docker/browser-qa-mcp` (the `agent-infra-` prefix was not retrofitted). It follows the HTTP, auth, MCP, container and docs contract below.

## HTTP surface (mirrors browser-qa-mcp)

- `GET /healthz` — **only** unauthenticated path → `{"status":"ok","version":"<v>","uptime_s":N}`.
- `POST /mcp` — MCP Streamable HTTP (JSON-RPC 2.0, stateless, JSON responses). Bearer required. `GET`/`DELETE /mcp` → 405.
- `GET /openapi.json` — OpenAPI 3.1 + `x-mcp-tools` (array of `{name, description, inputSchema}`). Bearer required.
- `GET /` — service info JSON (bearer), no UI.
- `/v1/*` REST routes where the service has an HTTP API (bearer).
- Security headers on every response: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`.
- Request body cap 1 MiB default.
- JSON logs to stdout: method/path/status/duration only. **Never** tokens, Authorization headers, query strings or bodies.

## Auth

- `MCP_TOKEN_FILE` wins over `MCP_TOKEN`; minimum 16 chars; **fail-closed** at startup.
- `Authorization: Bearer <token>`, constant-time comparison.
- 401 response JSON: `{"error":"unauthorized","message":"a valid Authorization: Bearer token is required"}`.

## MCP

- `initialize`: serverInfo `{name, version}`, non-empty `instructions`; every service has a `help` tool returning the usage guide.
- Tool names `snake_case`; args `snake_case`; results as `structuredContent` JSON + text block; errors as structured `{"error":"..."}`.
- Stateless: no server-side sessions; `GET`/`DELETE /mcp` → 405.

## Rust kit — `agent-infra-kit`

Pin via git tag: `agent-infra-kit = { git = "https://github.com/niels-emmer/agent-infra", tag = "kit-v0.1.0" }`.
Modules: `config`/`cli` (env, logging JSON, healthcheck, shutdown), `token` (load/validate/compare/bearer), `http` (health JSON, security headers, 401, streamable config), `mcp` (`RequestAuth`, `ok_json`, `err_json`, `tool`, `schema`), `args` (argument parsing helpers), `openapi` (`build_openapi`), `sqlite` (`Db`, migrations), `mcp_client` (feature `client`; used by Keyward).

## Golden file set (per service repo)

`AGENTS.md`, `README.md`, `API.md`, `INSTALL.md`, `CHANGELOG.md`, `LICENSE` (MIT), `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `.editorconfig`, `.gitignore`, `.dockerignore`, `.env.example`, `Dockerfile`, `docker-compose.yml`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md`, `docs/DEPLOYMENT.md`, `docs/decision-log.md`, `docs/threat-models/<name>.md`, `src/`, `tests/`, `scripts/` (if needed), `.github/workflows/ci.yml`, `.github/dependabot.yml`, optional `THIRD_PARTY.md`.

## CI / release / commits

- CI: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, `cargo build --release --locked`, `cargo audit`. Pinned `actions/checkout` SHA (v7.0.1), `dtolnay/rust-toolchain@stable`, `Swatinem/rust-cache@v2`.
- Dependabot: cargo, docker, github-actions (weekly).
- Version `0.1.0`, tag `v0.1.0`, GitHub release.
- Commit body carries `[ai]` + lifecycle report. Identity `niels-emmer <80741632+niels-emmer@users.noreply.github.com>`.

## Tokens & client config

- Host `.env` (0600, gitignored, never rsynced): `MCP_TOKEN=<64 hex>`, `LAN_IP=<host LAN IP>`, `PORT=<port>`, `PUBLIC_BASE_URL=http://192.0.2.10:<port>`, project extras.
- Client tokens: `~/.config/opencode/agent-infra.env` (`<NAME>_MCP_TOKEN=…`), mode 600, sourced by `~/.zshenv` (guarded `set -a; . …; set +a`).
- `opencode.json` → `mcp.servers.<name>`: `{"type":"remote","url":"http://192.0.2.10:<port>/mcp","headers":{"Authorization":"Bearer {env:<NAME>_MCP_TOKEN>"},"disabled":false}`.
- Do **not** `opencode service restart` during a live orchestrator session (kills sessions). Verification is via curl; registration applies on next service start.
- After all five: add the five entries to NanoClaw `container.json` (same shape as the existing `dendrite-admin` entry), backed up first.

## Container & deploy

- Multi-stage Dockerfile: `rust:<pinned>-slim-bookworm` builder → `debian:bookworm-slim` runtime + ca-certificates; non-root uid/gid 10001; `HEALTHCHECK` → `<name> healthcheck`.
- `docker-compose.yml`: `image: agent-infra-<name>:latest`, `container_name: agent-infra-<name>`, `restart: unless-stopped`, `env_file: .env`, `ports: "${LAN_IP:?set LAN_IP in .env}:${PORT:-<port>}:<port>"`, `read_only: true`, `tmpfs: /tmp:rw,noexec,nosuid,nodev,size=64m,mode=1777`, `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]`, `mem_limit` / `pids_limit` / `cpus`, own bridge network, logging json-file 10m×3, optional named volume `/data`.
- Server has no npm/GitHub registry access: build on the Mac `docker buildx build --platform linux/amd64 -t agent-infra-<name>:latest --load .`, `docker save | gzip`, rsync to `/home/deploy/docker/agent-infra-<name>/`, `docker load`, `docker compose up -d --no-build`. Check disk first (keep ≥1.5 GB free). Keep previous image id.
- rsync excludes `.git`, `target`, `.env`, `.env.*`, tests/coverage; includes `.env.example`; never overwrite the existing host `.env`.

## Onboarding prompt (in `INSTALL.md` + website)

```
Install the agent-infra <Name> MCP server for me.

Read these first:
- https://raw.githubusercontent.com/niels-emmer/agent-infra-<name>/main/INSTALL.md
- https://raw.githubusercontent.com/niels-emmer/agent-infra-<name>/main/API.md

Server: http://192.0.2.10:<port>/mcp  (MCP Streamable HTTP)
Auth:   Authorization: Bearer $<NAME>_MCP_TOKEN   (token in ~/.config/opencode/agent-infra.env)

Add it to my OpenCode MCP config as mcp.servers.<name> (type remote), then verify
with initialize + tools/list and call the `help` tool. Tell me what it can do.
```

## Website

`site/index.html` + `site/styles.css`, static, no build, no external fonts. One page; a section per project (tagline, what, endpoint, repo + docs links, the install prompt); conventions summary; footer. Pages via Actions (`.github/workflows/pages.yml`). Update the page in the same change that ships a project.

## gbrain / environment bookkeeping

- Build log: `notes/agent-infra-build-log` (append per milestone).
- Plan: `notes/agent-infra-plan` + `docs/PLAN.md`.
- Per service: update `notes/home-lan-services` (MCP servers + services tables), remember facts under entity `agent-infra`.
- Final: `@env` updates `~/.config/opencode/environment.json`; final verification + report.
