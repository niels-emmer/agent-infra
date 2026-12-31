---
type: note
title: "agent-infra — build plan (suite of 5 agent infrastructure services)"
tags: [agent-infra, plan, rust, mcp, suite]
updated: 2026-12-26
---

# agent-infra — build plan

Build the five `agent-infra` services in order, each in its own public repo, fully tested, security-audited, documented, deployed on `server`, registered with the agents, and presented on one GitHub Pages site — then move to the next.

Everything here was agreed in the grilling rounds (2026-12-26). `browser-qa-mcp` (port 8794) was a **separate** project during the build (not part of this suite); on 2026-12-27 it was added as the **sixth member** and fully integrated — see the amendment below.

### Amendment — 2026-12-27: browser-qa-mcp joins the suite

`browser-qa-mcp` (pre-existing shared headless-browser QA service, TypeScript/Node 22 + Playwright, no Rust kit) is now the sixth member of `agent-infra` and fully integrated (2026-12-27):
- it satisfies the suite's purpose (a shared capability served to agents over MCP on a private LAN) and its operational contract (`/healthz` open, `/mcp` bearer, `/openapi.json`, `GET /` info, `help` tool, `initialize.instructions`, suite 401 body, fail-closed token, LAN-only hardened container, threat model, docs);
- same naming and variables as the other five: repo `niels-emmer/agent-infra-browser-qa-mcp`, container/image/network `agent-infra-browser-qa-mcp` / `agent-infra-browser-qa-mcp:latest` / `agent-infra-browser-qa-mcp-net`, deploy dir `/home/deploy/docker/agent-infra-browser-qa-mcp`, local folder `~/repositories/agent-infra-browser-qa-mcp`, port **8794**, token `BROWSER_QA_MCP_TOKEN` in `~/.config/opencode/agent-infra.env`, opencode key `browser-qa-mcp`;
- same onboarding/offboarding: the shared `INSTALL.md` prompt (verifies with `help`) and an Offboarding section in every service's `INSTALL.md`; keyward fronts it as backend `browser-qa-mcp`; NanoClaw uses the shared stdio bridge;
- stack exception only: TypeScript/Node + Playwright instead of Rust (no `agent-infra-kit`), with matching container specifics (`node:22-bookworm-slim` stages, Chromium headless shell, `init: true`, `mem_limit: 1g`, `pids_limit: 256`, tmpfs `/tmp` 256 MB, `node -e fetch` healthcheck, no data volume).

## 0. Settled decisions

| Decision | Value |
| --- | --- |
| Suite / site repo | `niels-emmer/agent-infra` (public, MIT) |
| Site URL | https://niels-emmer.github.io/agent-infra/ (GitHub Actions Pages, static HTML/CSS) |
| Projects (build order) | **claimd → atlas → keyward → signalhub → blackbox** |
| Project repos | `niels-emmer/agent-infra-<name>` (public, MIT); local `~/repositories/agent-infra-<name>` |
| Language | **Rust for all five** (axum + rmcp + rusqlite, modelled on `mcp-todolist`) |
| Shared code | Rust crate `agent-infra-kit` in the suite repo (`kit/`), consumed as a pinned git tag dependency |
| Auth | Per-service bearer token. Server: `MCP_TOKEN_FILE` > `MCP_TOKEN` (fail-closed). Client: `~/.config/opencode/agent-infra.env` (`<NAME>_MCP_TOKEN`). |
| Hosting | `server` 192.0.2.10, LAN-only host-port binds, own Docker networks, **no** NPM/public exposure |
| Ports | claimd 8789 · atlas 8790 · keyward 8791 · signalhub 8792 · blackbox 8793 · browser-qa-mcp 8794 (8787 = workstation cyd-monitor) |
| Website | hand-written static page (`site/index.html` + `site/styles.css`), no build step; Pages via Actions |
| Publication | create public repo under `niels-emmer` + push + tag/release **pre-approved** once gates pass |
| Integration boundary | standalone repos; read-only reads of docker/NPM/MQTT allowed; no edits to existing services/repos; agent-config + gbrain/environment updates allowed |
| Keyward scope | fronts the 4 sibling suite MCP servers only (v1) |
| SignalHub v1 sources | HTTP/MCP publish + MQTT subscriber + signed GitHub webhook receiver |
| Blackbox v1 ingest | OpenCode sessions/usage (both machines) + git commits/PR/CI/deploy changes; NanoClaw sessions in v1.1 |
| Client registration | add each to `opencode.json` as built; add all five to NanoClaw `container.json` after the last service |
| Progress channels | gbrain build-log page + CYD panel presence/rows + ntfy notifications on milestones/blockers |
| Plan home | this file — `docs/PLAN.md` in `niels-emmer/agent-infra` + gbrain page `notes/agent-infra-plan` |
| After plan | **execute the whole plan unattended in the same session** (stop only on a blocking failure or a genuine fork) |

## 1. Global conventions (all five projects must be identical in shape)

### 1.1 Identity table

| # | Project | Repo | Port | Token env var | Host deploy dir | MCP server name / opencode key |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | claimd | `niels-emmer/agent-infra-claimd` | 8789 | `CLAIMD_MCP_TOKEN` | `/home/deploy/docker/agent-infra-claimd` | `claimd` |
| 2 | atlas | `niels-emmer/agent-infra-atlas` | 8790 | `ATLAS_MCP_TOKEN` | `/home/deploy/docker/agent-infra-atlas` | `atlas` |
| 3 | keyward | `niels-emmer/agent-infra-keyward` | 8791 | `KEYWARD_MCP_TOKEN` | `/home/deploy/docker/agent-infra-keyward` | `keyward` |
| 4 | signalhub | `niels-emmer/agent-infra-signalhub` | 8792 | `SIGNALHUB_MCP_TOKEN` | `/home/deploy/docker/agent-infra-signalhub` | `signalhub` |
| 5 | blackbox | `niels-emmer/agent-infra-blackbox` | 8793 | `BLACKBOX_MCP_TOKEN` | `/home/deploy/docker/agent-infra-blackbox` | `blackbox` |

Binary name = project name (`claimd`, `atlas`, …). Docker image + container name = `agent-infra-<name>`. Container host port mapping = `"192.0.2.10:${PORT:-<port>}:<port>"` (LAN IP only; never `0.0.0.0`).

### 1.2 Uniform HTTP / MCP surface (mirror `browser-qa-mcp`)

- `GET /healthz` — the **only** unauthenticated path → `{"status":"ok","version":"<v>","uptime_s":N}`.
- `POST /mcp` — MCP Streamable HTTP (JSON-RPC 2.0, stateless, JSON responses), `Authorization: Bearer <token>` required. `GET`/`DELETE /mcp` → 405.
- `GET /openapi.json` — bearer-protected OpenAPI 3.1 document, includes `x-mcp-tools` (JSON Schema per tool). (Matches browser-qa-mcp: only `/healthz` is open.)
- `GET /` — service info JSON (bearer-protected or 401; no UI).
- Optional project REST routes under `/v1/*` (bearer). Adapter-specific routes (e.g. SignalHub `POST /webhooks/github`) are documented exceptions.
- Security headers on every response (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`). Request body cap (1 MiB default; per-route higher only where documented).
- Structured JSON logs (tracing) to stdout: method/path/status/duration only — **never** tokens, Authorization headers, query strings or bodies.
- Bearer token: `MCP_TOKEN_FILE` wins over `MCP_TOKEN`; minimum 16 chars; **fail-closed** (process exits with a clear error without a token).
- MCP `initialize` serverInfo: `name`, `version`; a non-empty `instructions`; every service exposes a `help` tool (returns the onboarding/usage guide).
- Tool naming: `snake_case`; args `snake_case`; results returned as `structuredContent` + a text content block (parseable JSON); errors as structured `{ "error": "..." }`.

### 1.3 Shared Rust kit (`agent-infra-kit`, in suite repo `kit/`)

Pinned via git tag: `agent-infra-kit = { git = "https://github.com/niels-emmer/agent-infra", tag = "kit-v0.1.0" }` (bump tag when kit changes).

Exports (v0.1.0):
- `config`: env helpers (`env_str`, `env_opt`, `env_u16`, …), `port()`, `bind_host()` (default `0.0.0.0`), `public_base_url()`.
- `token`: `load_token()` from `MCP_TOKEN_FILE`/`MCP_TOKEN`; `require_token()` fail-closed (>=16 chars); constant-time compare (`subtle`).
- `http`: `bearer_auth(headers, expected)`; `security_headers` middleware; `run_server(addr, router, shutdown)`; `health_json(service, version, started_at)`.
- `mcp_http`: wrap `rmcp` `StreamableHttpService` (same pattern as `mcp-todolist/src/main.rs`: `LocalSessionManager`, `with_json_response(true)`, `with_legacy_session_mode(false)`, allowed-hosts handling), an axum handler doing bearer check → 401 JSON, plus `GET /healthz`, `GET /openapi.json`, `GET /`, `GET/DELETE /mcp` → 405.
- `mcp`: `RequestAuth` extension, `tool(name, desc, schema)` helper, `ok_json`, `err_json`.
- `openapi`: build the OpenAPI 3.1 doc (`build_openapi(name, version, base_url, tools, extra_paths)`) and inject `x-mcp-tools` from the tool definitions.
- `sqlite`: `open_db(path)` (bundled rusqlite, WAL, foreign_keys, busy_timeout), `Db` wrapper (`Arc<Mutex<Connection>>`), `run_migrations(conn, &[&str])`.
- `cli`: `init_logging()`, `healthcheck(port)` (GET `/healthz` on loopback; exit 0/1), `version()`; consistent `serve`/`healthcheck`/`version` subcommands pattern.
- `time`: RFC3339 now, epoch helpers.
- `mcp_client`: minimal Streamable-HTTP MCP client (initialize → notifications/initialized → tools/list|tools/call; Accept header handling; JSON + SSE parsing) — used by Keyward and tests.
- Unit tests inside the kit cover token loading/fail-closed, bearer compare, openapi shape, sqlite open/migrate, healthcheck.

### 1.4 Golden file set per project repo

`AGENTS.md` (first; commands, architecture map, invariants/traps), `README.md` (via public-repo-readme), `API.md` (connect section like browser-qa-mcp + tool table + raw JSON-RPC curl examples + REST), `INSTALL.md` (the "ask your agent to install" prompt + manual steps), `CHANGELOG.md`, `LICENSE` (MIT, "niels-emmer"), `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `.editorconfig`, `.gitignore`, `.dockerignore`, `.env.example`, `Dockerfile`, `docker-compose.yml`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md`, `docs/DEPLOYMENT.md`, `docs/decision-log.md`, `docs/threat-models/<name>.md`, `src/`, `tests/`, `scripts/` (if needed), `.github/workflows/ci.yml`, `.github/dependabot.yml`.
Optional: `THIRD_PARTY.md` if noteworthy, site section.

### 1.5 CI, release, commits

- CI (GitHub Actions, pinned action SHAs with version comments like browser-qa-mcp): `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` (unit + integration), `cargo build --locked --release`, `cargo audit` (via `rustsec/audit-check` or `cargo install cargo-audit`). Permissions `contents: read`. Concurrency cancel-in-progress.
- Dependabot: cargo, docker, github-actions (weekly).
- Local toolchain: cargo 1.91.1 / rustc 1.91.1 (present). CI runs current stable.
- Version: start `0.1.0`; tag `v0.1.0`; `gh release create v0.1.0` with notes.
- Commit bodies for non-trivial changes carry `[ai]` + the lifecycle report (instructions/lifecycle.md). Repo-local git identity: `niels-emmer <80741632+niels-emmer@users.noreply.github.com>`.
- No secrets or PII in tracked files; `.env` gitignored.

### 1.6 Tokens & client registration

- Server deploy dir has `.env` (mode 600, gitignored, **never** rsynced): `MCP_TOKEN=<64 hex>`, `PORT=<port>`, `PUBLIC_BASE_URL=http://192.0.2.10:<port>`, plus project extras.
- Generate: `openssl rand -hex 32`. Never echo the value in output/logs/commits.
- Client: append `<NAME>_MCP_TOKEN=<token>` to `~/.config/opencode/agent-infra.env` (mode 600). Add a guarded `~/.zshenv` block (same pattern as cyd.env/remote.env) sourcing `agent-infra.env` (`set -a; . …; set +a`). Verify with `zsh -c 'echo ${CLAIMD_MCP_TOKEN:+set}'` → `set`.
- `~/.config/opencode/opencode.json` → `mcp.servers.<name>`: `{"type":"remote","url":"http://192.0.2.10:<port>/mcp","headers":{"Authorization":"Bearer {env:<NAME>_MCP_TOKEN>"},"disabled":false}`.
- **Do NOT run `opencode service restart`** while the orchestrator session is live (it kills sessions — GBRAIN-MCP-README). The registration takes effect on the next service start; live verification uses curl.
- After all five: back up `workstation:~/nanoclaw/groups/agent-dm/container.json`, add the five entries (shape as the existing `dendrite-admin`: `"type":"http","url":"...","headers":{"Authorization":"Bearer <token>"}`), record that agent sessions pick it up on next start.

### 1.7 Container + deployment conventions (copy browser-qa-mcp)

Dockerfile: multi-stage (builder `rust:<major>-slim-bookworm` pinned tag → runtime `debian:bookworm-slim` + ca-certificates); non-root uid/gid 10001; binary at `/usr/local/bin/<name>`; `HEALTHCHECK` calls `<name> healthcheck` (or compose healthcheck). Docker-compose.yml: `image: agent-infra-<name>:latest`, `container_name: agent-infra-<name>`, `restart: unless-stopped`, `env_file: .env`, `ports: "192.0.2.10:${PORT:-<port>}:<port>"`, `read_only: true`, `tmpfs: /tmp:rw,noexec,nosuid,nodev,size=64m,mode=1777`, `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]`, `mem_limit: 256m` (adjust), `pids_limit: 128`, `cpus: 1.0`, own bridge network `agent-infra-<name>-net` (shared only when needed, e.g. Atlas socket-proxy), named volume only for `/data` if SQLite persists (`agent-infra-<name>-data:/data`), logging json-file max-size 10m max-file 3.
- Hosts has **no npm/GitHub registry access** (browser-qa-mcp discovery): build image on the Mac for `linux/amd64` (`docker buildx build --platform linux/amd64 -t agent-infra-<name>:latest --load .`), `docker save | gzip`, `rsync` to server, `docker load`, `docker compose up -d --no-build`. Check `ssh server 'df -h / | tail -1'` first (89% used, 11G free — keep ≥1.5G free). Keep the previous image id for rollback.
- Resync deploy files with rsync (exclude `.git`, `target`, `.env`, `.env.*`, tests/coverage; include `.env.example`); preserve the existing host `.env` (verify mtime unchanged).
- Host `.env` is created once (mode 600) before the first `up`.

### 1.8 Onboarding (uniform "ask your agent to install it" prompt)

Each repo has `INSTALL.md` beginning with this prompt (filled per project), and the website shows the same block per project:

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

### 1.9 Website (in `agent-infra/site/`)

- `site/index.html` + `site/styles.css` (hand-written, no build, no external fonts).
- One page: header (agent-infra — infrastructure for agents, not people), short "what/why", a **section per project** with: name + tagline, what it does, MCP endpoint/port, repo link, API/docs links, and a copyable "ask your agent to install" `<pre>` block; a conventions section; footer link to GitHub.
- `.github/workflows/pages.yml`: configure-pages, upload-pages-artifact (`path: site`), deploy-pages; permissions `contents: read`, `pages: write`, `id-token: write`; concurrency `pages`. Enable Pages with `build_type=workflow` once via `gh api`.
- Each project adds its section to the same page in the same change that publishes the repo; verify live page 200 and section present.

### 1.10 gbrain / environment bookkeeping

- Build log: gbrain page `notes/agent-infra-build-log` (append one line per milestone: date, project, step, result, evidence).
- Plan: this file → `docs/PLAN.md` in `agent-infra` + gbrain page `notes/agent-infra-plan`.
- Per service: add rows to `notes/home-lan-services` (MCP servers table + services) and remember 2–4 facts under entity `agent-infra` (`tools.gbrain.remember`, provenance = session, content_origin `tool_output`).
- Final pass: `@env`-assisted update of `~/.config/opencode/environment.json` (`services`, token locations, ports) and refresh facts.

## 2. Orchestration rules (unattended run)

1. **Gate:** do not start project N+1 until project N passes every item of the Definition of Done (§4) and the site shows it.
2. **Stop and report** (do not guess) if: gh auth broken; server unreachable; a port is taken and no free port in 8789–8798; server disk < 3 GB; image build/load fails twice; CI/pytest-equivalent fails twice on the same error; a blocking security finding cannot be fixed; a destructive/irreversible step is needed; a genuine product fork appears.
3. **Two-failure rule** (AGENTS rule 40): if the same command fails twice identically, change approach; do not retry a third time.
4. **No secrets in output**: generate/transport tokens without echoing; never paste into chat, logs or commits.
5. **Reporting:** CYD `presence` per project step (probe once; fall back to chat) + an `ntfy` POST to a configured topic (discover from environment; else fall back to gbrain + CYD and note it) at: suite start, each project start, each project done, blocker, suite done; append to the gbrain build log at every milestone. `notes/agent-infra-build-log` is the durable record.
6. **Evidence:** every "done" claim cites the command run and observed output.
7. **Deployment safety:** back up nothing destructive; keep previous image id; never overwrite host `.env`; never touch `browser-qa-mcp` or other existing services.
8. **Lifecycle:** treat each project as a non-trivial request: research → clarify (already settled) → plan → build → test → review (`@reviewer`) → security (`@security-auditor`) → docs + commit. Commit bodies carry `[ai]` + the lifecycle report.
9. **Skills per project:** `new-app-scaffold`, `self-hosted-app`, `mcp-server-authoring`, `api-discoverability-for-agents`, `docker-patterns`, `security-hardening`, `threat-modeling`, `test-patterns`, `ci-workflows`, `public-repo-readme`, `release-engineering`, `writing-for-agents`.
10. **Context safety:** the plan is the source of truth. If the session compacts, re-read this file/gbrain page and the build log before continuing.

## 3. Phase 0 — suite bootstrap (`niels-emmer/agent-infra`)

Tasks:
1. Preflight: `gh auth status` (niels-emmer), `ssh server` works, ports 8789–8793 free, disk check; confirm `agent-infra` repo/name free.
2. Create gbrain pages: `notes/agent-infra-plan` (this plan) and `notes/agent-infra-build-log`; add fact(s) under entity `agent-infra`.
3. Create local `~/repositories/agent-infra` (git `main`): LICENSE (MIT), README.md, AGENTS.md, .gitignore, .editorconfig, CONTRIBUTING.md, CODE_OF_CONDUCT.md, SECURITY.md, .github/workflows/ci.yml (kit: fmt/clippy/test/build/audit), .github/workflows/pages.yml, .github/dependabot.yml, docs/PLAN.md (this file), docs/CONVENTIONS.md (the distilled §1), docs/decision-log.md, site/index.html + site/styles.css.
4. Build `kit/` (`agent-infra-kit` v0.1.0) with tests; run `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test` locally.
5. Commit `[ai]` + lifecycle report. Create `niels-emmer/agent-infra` public, push main; set description/topics (`agent-infra`, `agents`, `mcp`, `homelab`, `rust`).
6. Enable Pages (workflow build type); verify `https://niels-emmer.github.io/agent-infra/` returns 200 with the placeholder page; verify CI green.
7. Tag `kit-v0.1.0` and push. (Services pin this tag.)
8. Log + notify.

Gate: suite repo public, site live, kit tag exists, CI green.

## 4. Definition of Done (gate before the next project)

For project `<name>`:
- [ ] Local repo scaffolded with the golden file set; `AGENTS.md` first; `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` pass; CI workflow + dependabot present.
- [ ] `docs/threat-models/<name>.md` written (STRIDE + accepted risks); `@security-auditor` review has no blocking findings; `cargo audit` clean; `@reviewer` pass.
- [ ] Docs complete: README, API.md (connect + raw JSON-RPC curl examples), INSTALL.md (prompt), ARCHITECTURE, DEVELOPMENT, DEPLOYMENT, decision-log, CHANGELOG, SECURITY, CONTRIBUTING, CODE_OF_CONDUCT, LICENSE, `.env.example`.
- [ ] Image built for `linux/amd64` from the Mac; shipped + loaded on server; container `agent-infra-<name>` up healthy; non-root uid 10001, read_only, cap_drop ALL, no-new-privileges; `ss -tlnp` proves `192.0.2.10:<port>` only (not 0.0.0.0); own network; no NPM/public.
- [ ] Live verification from the Mac: `GET /healthz` 200 (`{status:"ok",version,uptime_s}`); `POST /mcp` without/wrong token → 401; `initialize` + `tools/list` with token → expected tools; at least one real `tools/call` per tool family returns expected structured JSON; `GET /openapi.json` → 200 with token / 401 without; API.md examples work.
- [ ] Public repo `niels-emmer/agent-infra-<name>` created (MIT, description/topics), `main` pushed, CI green, tag `v0.1.0` + GitHub release.
- [ ] Token generated; added to host `.env` (600) and `~/.config/opencode/agent-infra.env` (600); env sourced via `~/.zshenv`; `opencode.json` `mcp.servers.<name>` added; verification that `zsh -c` sees the env var; **no** `opencode service restart` while the session is live.
- [ ] gbrain: `notes/home-lan-services` updated (MCP + services tables), facts remembered under `agent-infra`, build log appended.
- [ ] Website: section added for the project (with live repo link + install prompt); pushed; Pages deploy verified (curl 200 + grep).
- [ ] CYD presence updated and ntfy sent (or fallback noted); previous image id recorded for rollback.
- [ ] A short "project completion" note appended to the build log with the evidence.

## 5. The five project specifications

### P1 — agent-infra-claimd (port 8789, Claim & lease broker)
**Why:** parallel OpenCode sessions and NanoClaw agents collide on repos, branches, ports, stacks, devices, DBs; todos have no ownership. claimd gives mutual exclusion with TTLs.
**Data (SQLite `/data/claimd.db`):** `leases(id TEXT pk, key TEXT, owner TEXT, reason TEXT NULL, mode TEXT CHECK exclusive|shared, ttl_seconds INTEGER, created_at INTEGER, renewed_at INTEGER, expires_at INTEGER, released_at INTEGER NULL)`; index(key, expires_at). PRAGMA integrity check available via CLI. `key` validation: 1–200 chars `[A-Za-z0-9_.:/@-]`. `owner` 1–100 chars (agent / session id). Default ttl 300s, min 10, max 86400. Expiry computed on read + background sweep (5s) marking expired (or simply ignored/cleaned).
**Semantics:** exclusive conflicts with any active lease on the key; shared conflicts only with an exclusive; expired/released never conflict. Claim is atomic (BEGIN IMMEDIATE). Releasing/renewing requires the same owner.
**MCP tools:** `help`, `claim(key, owner, reason?, mode?, ttl_seconds?)` → `{granted, lease|conflict}`, `renew(lease_id, owner, ttl_seconds?)`, `release(lease_id, owner)`, `who(key)`, `list_leases(owner?, key_prefix?, active_only?)`, `await_claim(key, owner, reason?, mode?, ttl_seconds?, wait_seconds<=30)` (polls, returns granted or still_busy).
**HTTP API (bearer):** `POST /v1/leases`, `POST /v1/leases/{id}/renew`, `DELETE /v1/leases/{id}`, `GET /v1/leases?key=&owner=&active=`, `GET /v1/leases/{id}`.
**CLI:** `claimd serve`, `claimd healthcheck`, `claimd version`, `claimd claim <key> --owner <o> [--reason] [--ttl] [--mode]`, `claimd renew <id> --owner`, `claimd release <id> --owner`, `claimd who <key>`, `claimd list [--owner]` (client commands call the local HTTP API; token from `--token`/`MCP_TOKEN`/`MCP_TOKEN_FILE`).
**Key tests:** conflict matrix (exclusive/shared), expiry + renew, owner mismatch, expired not blocking, persistence across restart, initial parse rejection, MCP initialize/tools/list + every tool round-trip, auth 401, openapi, healthz.
**Threat model notes:** token = full control; lease flooding cap (e.g. max 10 000 active, 429/error beyond); no sensitive payload; validate lengths/characters.

### P2 — agent-infra-atlas (port 8790, service catalogue + health oracle)
**Why:** agents need "what exists, where, how do I call it, is it up" without reading a 168 KB JSON or probing; drift (broken hosts, stale config) goes unnoticed.
**Sources (read-only):**
- Docker on its host via a restricted socket-proxy sidecar (`ghcr.io/tecnativa/docker-socket-proxy:0.3.0`, `CONTAINERS=1 NETWORKS=1 IMAGES=1 POST=0`, socket `:ro`, internal only): GET `/containers/json?all=1` → name, image, state, health, ports, compose project label.
- nginx-proxy-manager DB: bind-mount `/home/deploy/dockerdata/nginx/npmplus:/npm:ro`; on each scan copy `database.sqlite` (+ `-wal`/`-shm`) to a temp snapshot and read `proxy_host` (domain_names, forward_host, forward_port, enabled, is_deleted) read-only → web entries + `resolve_domain`.
- Manual registration via MCP/HTTP (used for MCP servers, suite services, external integrations): name, kind (`service|mcp|integration`), url/endpoint, host, port, description, repo_url, tags, auth_note (informational only; never a secret), health_url, enabled.
**Data (SQLite `/data/atlas.db`):** `services`, `proxy_hosts`, `health` (latest + small history), `changes` (id, at, service, kind, summary), `meta`.
**Refresh:** startup + every 60s: re-import docker/NPM; health-probe registered services with a `health_url` (GET, 3s timeout, http/https only, deny metadata/link-local; record ok/latency/status/error); diff → insert `changes` rows.
**MCP tools:** `help`, `list_services(kind?, tag?, source?)`, `get_service(name_or_id)`, `check_health(service_or_url)` (on-demand probe), `what_changed(since)`, `resolve_domain(domain)`, `register_service(...)`.
**HTTP API (bearer):** `GET /v1/services`, `POST /v1/services`, `GET/DELETE /v1/services/{id}`, `GET /v1/health`, `GET /v1/changes?since=`, `GET /v1/domains/{domain}`.
**CLI:** `atlas serve|healthcheck|version`, `atlas import <json>` (bulk seed), `atlas list`.
**Seed:** after deploy, register the five suite services + their MCP endpoints (and optionally seed the main LAN services from `notes/home-lan-services`).
**Key tests:** docker JSON mapping fixture; NPM sqlite fixture (create temp sqlite); register/list/get/delete (auth); health probe ok/fail against local fixture; change/diff log; domain resolve; probe URL validation (reject `file:`, metadata IP); openapi/tools list.
**Threat model notes:** docker socket via read-only proxy (never direct socket); NPM DB read-only snapshot; probe SSRF guard; no secrets stored.

### P3 — agent-infra-keyward (port 8791, capability gateway for the suite MCP servers)
**Why:** agents hold long-lived LAN tokens in scattered files; Keyward becomes one front door: it injects the real upstream token server-side and binds each agent principal to allowed backend tools, with an audit log.
**v1 scope:** fronts the four sibling suite MCP servers (claimd, atlas, signalhub, blackbox); existing LAN MCPs stay direct.
**Data (SQLite `/data/keyward.db`):** `principals(id, name UNIQUE, token_hash UNIQUE, capabilities TEXT JSON, created_at, revoked_at, last_used_at)`, `audit(id, at, principal, backend, tool, ok, latency_ms, error)`.
**Config:** `KEYWARD_BACKENDS` (JSON env or file, e.g. `[{"name":"claimd","url":"http://192.0.2.10:8789/mcp","token_file":"/run/secrets/claimd_token"}]`); compose mounts sibling deploy token files read-only (`/home/deploy/docker/agent-infra-claimd/.env` is not a token file — so also expose each sibling's token as a file `/home/deploy/docker/agent-infra-<name>/mcp_token` (600) and bind-mount those read-only into Keyward). *Implementation note: standardise from P1 onward: write the same token to `.env` (for the service) and `mcp_token` file (for Keyward).*
**Auth:** the service's own `MCP_TOKEN` = default principal `default` (full capability). Additional principals via CLI: `keyward principal add <name> --cap 'claimd:*' --cap 'atlas:...'` → prints a `kw_…` token once (store SHA-256 hash only, like mcp-todolist). Capabilities: `<backend>:*` or `<backend>:<tool>`; allowed if matched. `last_used_at` updates. Revoked → 401.
**MCP surface (aggregated):** for each allowed backend, `tools/list` from the backend (cache ~60s) → tool name `<backend>__<tool>` with description prefixed `[<backend>]`; `tools/call` routes to the backend's `/mcp` with its bearer token (using `mcp_client`), records audit, returns result. Plus meta tools `keyward_whoami`, `keyward_backends`, `keyward_help`.
**HTTP API (bearer):** `GET /v1/backends` (health/status), `GET /v1/audit?principal=&since=&limit=`, `GET /v1/whoami`.
**CLI:** `keyward serve|healthcheck|version`, `keyward principal add|list|revoke`, `keyward audit list [--limit]`, `keyward backends list`.
**Key tests:** capability matching; aggregation against mock MCP backends (tiny test axum servers); upstream token injection asserted by mock; audit rows; revoked/other-capability backends hidden; 401; tools call proxied result; hash not plaintext.
**Threat model notes:** Keyward stores/uses all sibling tokens → least mounts, no logs; hashed principal tokens; fixed backend URLs (no SSRF); LAN-only.

### P4 — agent-infra-signalhub (port 8792, durable event inbox / signal bus)
**Why:** events are siloed (nanoclaw webhook, ntfy, MQTT P1 feed, HA, monitors, CI); agents poll or miss them; CYD `ask` blocks a session. SignalHub is an append-only, replayable inbox with cursors and adapters.
**Data (SQLite `/data/signalhub.db`):** `events(id INTEGER PK AUTOINCREMENT, at INTEGER, type TEXT, subject TEXT NULL, source TEXT NULL, payload TEXT JSON, dedupe_key TEXT UNIQUE NULL)`; index(type, at), index(subject). Retention `RETENTION_DAYS` (default 30) pruned periodically. Payload cap 16 KB; type `^[a-z0-9_.-]{1,100}$`.
**MCP tools:** `help`, `publish(type, subject?, payload?, source?, dedupe_key?)` → `{id, duplicate: bool}`, `events_since(after_id=0, types?, subject?, limit<=200)` → `{events, next_cursor}`, `wait_for_events(after_id, types?, subject?, timeout_seconds<=25)` → events or `{timed_out:true}`, `get_event(id)`, `topics()` (counts/last seen).
**HTTP API (bearer):** `POST /v1/events`, `GET /v1/events?after_id=&type=&subject=&limit=`, `GET /v1/events/{id}`, `GET /v1/topics`.
**Adapters:**
- MQTT: env `MQTT_URL` (default `mqtt://192.0.2.10:1883`), `MQTT_TOPICS` (default `sensors/power/p1meter/#`) using `rumqttc`; maps message → type `mqtt.<topic>`, subject = topic, payload `{text, value?:number}`; reconnects.
- GitHub webhook: `POST /webhooks/github` (HMAC-SHA256 `X-Hub-Signature-256` verified with `GITHUB_WEBHOOK_SECRET`, fail-closed if unset; 401 on bad signature) → event type `github.<X-GitHub-Event>`, subject `<repo full_name>`, small payload subset; note: LAN-only means GitHub cannot deliver until later exposed via NPM — build/test locally with signed curl; document as follow-up.
- The endpoint is the only route not behind the bearer gate (signature is its auth); document it.
**CLI:** `signalhub serve|healthcheck|version`, `signalhub publish <type> [--subject] [--payload JSON]`, `signalhub tail [--since] [--type]`.
**Key tests:** publish/query/cursor/limit/filter; dedupe; wait timeout + event wake; payload size/type validation; GitHub valid/invalid signature; MQTT mapping unit; retention prune; auth; openapi/tools list.
**Threat model notes:** inbound payloads untrusted (cap size, no execution, JSON only); webhook signature mandatory; no secret echo; MQTT broker is LAN anonymous.

### P5 — agent-infra-blackbox (port 8793, agent run & change ledger)
**Why:** what agents did, changed, cost and failed is scattered (OpenCode data on two machines, NanoClaw sessions/logs, git/PR/CI/deploy); rule 16 audit trail is manual. Blackbox is the durable, queryable record.
**Data (SQLite `/data/blackbox.db`):** `runs(id, run_uid UNIQUE, actor, host, harness, session_id, model, status, started_at, ended_at, tokens_in, tokens_out, cost_usd, tool_calls, summary, meta JSON)`; `changes(id, change_uid UNIQUE NULL, kind CHECK ('commit','pr','ci','deploy','note'), repo, ref, sha, actor, is_ai INTEGER, title, summary, url, at, meta JSON)`; indexes on at/repo.
**Ingest v1:**
- `POST /v1/runs` (upsert by `run_uid`), `POST /v1/changes` (upsert by `change_uid` or `repo+sha+kind`).
- `blackbox sync-opencode --data-dir <path> --server-url <url> --token-file <file>` (or env) — inspects the local OpenCode data store (discover the exact format at implementation: SQLite `opencode.db` and/or session JSON) and pushes normalised run records. A `--dry-run` prints what would be sent.
- `blackbox sync-git --repo <path> [--since <date>]` — git log (std or `git2`) → changes of kind `commit`; AI detection: `[ai]` in commit body; files count; repo name from remote/origin.
- `blackbox record-deploy`/generic `POST /v1/changes` for CI/PR/deploy events reported by scripts/agents.
- NanoClaw session ingestion = v1.1 (documented).
**MCP tools:** `help`, `runs(actor?, harness?, since?, status?, limit<=200)`, `changes(repo?, since?, kind?, limit<=200)`, `cost(since?, actor?)`, `who_touched(path, since?)`, `timeline(since?, limit)`, `record_change(kind, repo, sha?, ref?, title, summary?, url?, is_ai?, meta?)`.
**HTTP API (bearer):** those reads + ingest.
**CLI:** `blackbox serve|healthcheck|version`, `blackbox sync-opencode …`, `blackbox sync-git …`.
**Key tests:** upsert/dedupe; filters/pagination; cost aggregation; who_touched (match meta files); AI attribution detection; sync-git against temp repo; sync-opencode against a fixture store; auth; openapi/tools list.
**Threat model notes:** session data can be sensitive — store summaries/meta, cap sizes, never copy full transcripts by default; SQLite local; no external tokens required by the service.

## 6. Final phase — suite completion (after P5)

1. NanoClaw: back up + add the five MCP entries to `workstation:~/nanoclaw/groups/agent-dm/container.json` (shape of existing `dendrite-admin`; literal bearer headers like the existing entries). Note next-session pickup.
2. `@env`-assisted `environment.json` update: add `services.agent-infra-<name>` URLs/status, token locations, ports; note `notes/home-lan-services` updated.
3. gbrain final: verify `notes/agent-infra-plan`, `notes/agent-infra-build-log`, `notes/home-lan-services`, facts under `agent-infra`.
4. Suite verification: all five `/healthz` 200 from the Mac; all five `/mcp` 401 without token and `initialize`+`tools/list` with token; `GET /openapi.json` 200/401; one real tool call each; `ss -tlnp` only LAN IP; containers healthy/hardened; site page 200 with 5 sections and live links; all repos public with green CI and v0.1.0 releases.
5. CYD alert + ntfy completion; final build-log entry; final report to the user (what changed, verification evidence, residual risks, optional follow-ups: expose SignalHub GitHub webhook via NPM; wire Keyward to existing LAN MCPs; Blackbox NanoClaw sessions).

## 7. Ports, URLs, tokens quick reference

| Project | LAN base URL | MCP | Token env | Repo |
| --- | --- | --- | --- | --- |
| claimd | http://192.0.2.10:8789 | `POST /mcp` | `CLAIMD_MCP_TOKEN` | https://github.com/niels-emmer/agent-infra-claimd |
| atlas | http://192.0.2.10:8790 | `POST /mcp` | `ATLAS_MCP_TOKEN` | https://github.com/niels-emmer/agent-infra-atlas |
| keyward | http://192.0.2.10:8791 | `POST /mcp` | `KEYWARD_MCP_TOKEN` | https://github.com/niels-emmer/agent-infra-keyward |
| signalhub | http://192.0.2.10:8792 | `POST /mcp` | `SIGNALHUB_MCP_TOKEN` | https://github.com/niels-emmer/agent-infra-signalhub |
| blackbox | http://192.0.2.10:8793 | `POST /mcp` | `BLACKBOX_MCP_TOKEN` | https://github.com/niels-emmer/agent-infra-blackbox |
| suite/site | https://niels-emmer.github.io/agent-infra/ | — | — | https://github.com/niels-emmer/agent-infra |

Common endpoints: `GET /healthz` (open), `POST /mcp`, `GET /openapi.json` (bearer), `GET /.well-known/mcp.json` (bearer, optional add-on; browser-qa-mcp does not have it — not required).

### Amendment — 2026-12-31: four more services join the suite (shelf, visor, seer, runner)

The suite grew from six to ten members. Same contract (CONVENTIONS), same kit (`kit-v0.1.2`,
unchanged), same golden file set, same CI, same MIT/public repos under `niels-emmer`. Port block
is now **8789–8798**.

| # | Project | Port | Token env | What it does |
| --- | --- | --- | --- | --- |
| 7 | shelf | 8795 | `SHELF_MCP_TOKEN` | Content-addressed blob store for agent files: sha256-keyed bytes, metadata (content type, filename, labels, owner), optional TTL (1–2592000 s), byte quota (`MAX_BLOB_BYTES` 32 MiB / `MAX_TOTAL_BYTES` 1 GiB), attachment-only downloads + inline-safe content-type allow-list. Tools: `help`, `put_blob`, `get_blob`, `list_blobs`, `delete_blob`, `stats`. REST: `PUT`/`POST`/`GET /v1/blobs`, `GET`/`HEAD`/`DELETE /v1/blobs/{sha}`, `…/meta`, `/v1/stats`. |
| 8 | visor | 8796 | `VISOR_MCP_TOKEN` | Durable approval broker (human-in-the-loop consent): pending→approved/denied/cancelled/expired state machine, sha256 fingerprint of `action\ndetail`, optional ntfy push (body never includes `detail`), `MAX_PENDING` back-pressure, expiry on read + 10 s sweep. Tools: `help`, `request_approval`, `get_approval`, `await_approval` (≤25 s), `list_approvals`, `decide_approval`, `cancel_approval`, `verify_approval`. REST `/v1/approvals…` (+ decide/cancel/verify). |
| 9 | seer | 8797 | `SEER_MCP_TOKEN` | Read-only container log query via a GET-only docker-socket-proxy sidecar (`CONTAINERS=1`, `POST=0`). **Stateless — no SQLite/volume.** Demuxes Docker's multiplexed log stream (raw-text fallback), strips timestamps, regex grep/search (`regex` crate, ≤200 chars), `errors` preset, hard caps (`lines` ≤2000, `MAX_OUTPUT_BYTES` 256 KiB). Tools: `help`, `list_sources`, `tail`, `search`, `errors`. REST `/v1/sources`, `/v1/logs`, `/v1/search`. |
| 10 | runner | 8798 | `RUNNER_MCP_TOKEN` | Clean-image sandbox executor via a dedicated write-capable containers-only docker-socket-proxy sidecar (`CONTAINERS=1`, `POST=1`). `RUNNER_IMAGES` allowlist required (pre-pulled, never pulled by the service). Fixed pure container spec: network none, cap_drop ALL, no-new-privileges, memory/nano-cpus/pids caps, LogConfig none, tmpfs /tmp, uid 10001, no binds/ports/devices; `cmd` argv (no shell), literal `env`, `files` tar into `/work`, `stdin` → `/work/.runner-stdin`; timeout→kill; container always deleted; SQLite ledger without stdout/stderr. Tools: `help`, `images`, `run`, `list_runs`, `get_run`. REST `/v1/runs`, `/v1/runs/{id}`, `/v1/images`. |

**Settled in the 2026-12-31 round:** four new public repos (`niels-emmer/agent-infra-{shelf,visor,seer,runner}`)
with the full golden set; deploy all four on the suite host; visor notification = optional ntfy push + pull queue
(no inter-service secret); all-in-one install = a one-line client script (`scripts/install-all.sh`) **and** a
single agent prompt covering deploy + register + integrate; runner accepts argv + stdin + a small file map.

**Host note:** since 2026-12-29 the LAN-only suite runs on `server` (`192.0.2.10`, user `deploy`,
deploy dirs `/home/deploy/docker/agent-infra-<name>`); the client reaches it through the loopback relay
(`127.0.0.1:18789–18798`).

**Delivered with the four services (suite repo):** README + site cards for all ten services (what/why/when),
an **All-in-one** section on the site and in the README (`ALL-IN-ONE.md`: prompt + one-liner + flags + undo),
configurator/extended prompts for the new services and the all-in-one blocks, CONVENTIONS identity table +
documented deviations, `docs/AGENT-USAGE.md` + skill + moment map, this amendment, decision log, CHANGELOG,
and tests (`tests/site-app.test.js` extended; `tests/install-all.test.js` new).
