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
| browser-qa-mcp | `niels-emmer/agent-infra-browser-qa-mcp` | 8794 | `BROWSER_QA_MCP_TOKEN` | `browser-qa-mcp` |
| shelf | `niels-emmer/agent-infra-shelf` | 8795 | `SHELF_MCP_TOKEN` | `shelf` |
| visor | `niels-emmer/agent-infra-visor` | 8796 | `VISOR_MCP_TOKEN` | `visor` |
| seer | `niels-emmer/agent-infra-seer` | 8797 | `SEER_MCP_TOKEN` | `seer` |
| runner | `niels-emmer/agent-infra-runner` | 8798 | `RUNNER_MCP_TOKEN` | `runner` |

Binary = project name. Docker image + container = `agent-infra-<name>`. Host deploy dir = `/home/deploy/docker/agent-infra-<name>`. Host port bind = `"${LAN_IP:?set LAN_IP in .env}:${PORT:-<port>}:<port>"` (`LAN_IP` is the host LAN address in `.env`; never `0.0.0.0`). Ports run 8789–8798 (8799+ free for new services).

**Documented per-service deviations (in that repo's `docs/decision-log.md`):**

- **browser-qa-mcp** — TypeScript/Node 22 + Playwright instead of Rust; no kit; see the paragraph below.
- **shelf** — upload routes carry a larger body cap (`PUT /v1/blobs` = `MAX_BLOB_BYTES + 4096`; `POST /v1/blobs` additionally capped at 2 MiB in the handler); everything else stays 1 MiB.
- **seer** — **stateless**: no SQLite and no data volume (Docker is the source of truth). Its compose stack includes a GET-only `docker-socket-proxy` sidecar (`CONTAINERS=1`, `POST=0`, socket `ro`, private network, no published ports).
- **runner** — requires `RUNNER_IMAGES` (comma-separated allowlist of pre-pulled images, fail-closed) and ships a write-capable containers-only `docker-socket-proxy` sidecar (`CONTAINERS=1`, `POST=1`, socket `ro`, private network, no published ports). The container spec is a pure, fixed function; images are never pulled by the service.
- **visor** — optional `NTFY_URL` + `NTFY_TOPIC` env for the human notification; no other service dependency.

`browser-qa-mcp` (port 8794) is the **sixth member** of the suite and follows this contract exactly like the five Rust services: repo `niels-emmer/agent-infra-browser-qa-mcp`, container/image/network `agent-infra-browser-qa-mcp` / `agent-infra-browser-qa-mcp:latest` / `agent-infra-browser-qa-mcp-net`, deploy dir `/home/deploy/docker/agent-infra-browser-qa-mcp`, token env `BROWSER_QA_MCP_TOKEN` in `~/.config/opencode/agent-infra.env`, opencode key `browser-qa-mcp`, NanoClaw via the shared stdio bridge, keyward backend `browser-qa-mcp`. Stack exception: TypeScript/Node 22 + Playwright instead of Rust (no `agent-infra-kit`), with the matching container specifics (`node:22-bookworm-slim` stages, Chromium headless shell, `init: true`, `mem_limit: 1g`, `pids_limit: 256`, tmpfs `/tmp` 256 MB, `node -e fetch` healthcheck, no data volume).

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
- **Usage triggers everywhere:** `initialize.instructions` and the tool descriptions must state **when to call** the service/tool (not only what it does); `help` carries the full `When to use` recipe. Each repo also ships a root `AGENT-USAGE.md` wrapped in `<!-- agent-infra:<name>:start -->` / `<!-- agent-infra:<name>:end -->` markers with the same contract, and `INSTALL.md`'s prompt merges it into the user's always-on instructions. The combined suite contract is [AGENT-USAGE.md](AGENT-USAGE.md). Keep the three copies in sync in the same change that alters a tool or trigger.
- Tool names `snake_case`; args `snake_case`; results as `structuredContent` JSON + text block; errors as structured `{"error":"..."}`.
- Stateless: no server-side sessions; `GET`/`DELETE /mcp` → 405.

## Rust kit — `agent-infra-kit`

Pin via git tag: `agent-infra-kit = { git = "https://github.com/niels-emmer/agent-infra", tag = "kit-v0.1.0" }`.
Modules: `config`/`cli` (env, logging JSON, healthcheck, shutdown), `token` (load/validate/compare/bearer), `http` (health JSON, security headers, 401, streamable config), `mcp` (`RequestAuth`, `ok_json`, `err_json`, `tool`, `schema`), `args` (argument parsing helpers), `openapi` (`build_openapi`), `sqlite` (`Db`, migrations), `mcp_client` (feature `client`; used by Keyward).

## Golden file set (per service repo)

`AGENTS.md`, `README.md`, `API.md`, `AGENT-USAGE.md`, `INSTALL.md`, `CHANGELOG.md`, `LICENSE` (MIT), `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `.editorconfig`, `.gitignore`, `.dockerignore`, `.env.example`, `Dockerfile`, `docker-compose.yml`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md`, `docs/DEPLOYMENT.md`, `docs/decision-log.md`, `docs/threat-models/<name>.md`, `src/`, `tests/`, `scripts/` (if needed), `.github/workflows/ci.yml`, `.github/dependabot.yml`, optional `THIRD_PARTY.md`.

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
- After all ten: register the services in NanoClaw as stdio-bridge entries via the shared bridge script (`agent-infra-mcp-stdio.mjs`; env `AGENT_INFRA_MCP_NAME`, `AGENT_INFRA_MCP_URL`, `AGENT_INFRA_MCP_TOKEN`, `NO_PROXY`/`no_proxy`), added with the NanoClaw DB CLI (`ncl groups config add-mcp-server`) and mirrored to `container.json`. Plain `type: http` entries collide in the container's opencode 1.4.17, which keys remote-MCP bearer headers per host.
- **All-in-one install:** `scripts/install-all.sh` (wiring an existing suite into an OpenCode client: `mcp.servers.<name>`, instruction files, `instructions` array; idempotent; token values never printed; see `ALL-IN-ONE.md`) plus the all-in-one prompt (deploy + register + integrate the whole suite). `tests/install-all.test.js` covers the script; `tests/site-app.test.js` asserts the baked all-in-one prompt in `site/index.html` and the prompt in `ALL-IN-ONE.md` equal `buildAllInOne()` in `site/app.js`.

## Container & deploy

- Multi-stage Dockerfile: `rust:<pinned>-slim-bookworm` builder → `debian:bookworm-slim` runtime + ca-certificates; non-root uid/gid 10001; `HEALTHCHECK` → `<name> healthcheck`. (browser-qa-mcp: `node:22-bookworm-slim` build + runtime with Chromium headless shell, uid 10001, `node -e fetch` healthcheck.)
- `docker-compose.yml`: `image: agent-infra-<name>:latest`, `container_name: agent-infra-<name>`, `restart: unless-stopped`, `env_file: .env`, `ports: "${LAN_IP:?set LAN_IP in .env}:${PORT:-<port>}:<port>"`, `read_only: true`, `tmpfs: /tmp:rw,noexec,nosuid,nodev,size=64m,mode=1777`, `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]`, `mem_limit` / `pids_limit` / `cpus`, own bridge network, logging json-file 10m×3, optional named volume `/data`.
- Server has no npm/GitHub registry access: build on the Mac `docker buildx build --platform linux/amd64 -t agent-infra-<name>:latest --load .`, `docker save | gzip`, rsync to `/home/deploy/docker/agent-infra-<name>/`, `docker load`, `docker compose up -d --no-build`. Check disk first (keep ≥1.5 GB free). Keep previous image id.
- rsync excludes `.git`, `target`, `.env`, `.env.*`, tests/coverage; includes `.env.example`; never overwrite the existing host `.env`.

## Onboarding prompt (in `INSTALL.md` + website)

`<NAME>` is the project name uppercased with `-` → `_` (e.g. `browser-qa-mcp` → `BROWSER_QA_MCP_TOKEN`). The same wording works for all ten services.

The canonical prompt is the OpenCode "connect" form below. The website's configurator generates variants of it: the visitor's server address in place of `192.0.2.10`, a deploy-first step linking `docs/DEPLOYMENT.md` (read by the agent when the service is not running yet), and the connect + always-on step for the chosen host — OpenCode, NanoClaw (shared stdio bridge in [Tokens & client config](#tokens--client-config)), Claude Code (`claude mcp add --transport http`, user-level `CLAUDE.md`) or a generic `AGENTS.md` host. Keep the canonical prompt, the baked default prompts in `site/index.html` and `buildPrompt()` in `site/app.js` in sync; `tests/site-app.test.js` asserts the baked defaults equal the generator output.

```
Install the agent-infra <Name> MCP server for me.

Read these first:
- https://raw.githubusercontent.com/niels-emmer/agent-infra-<name>/main/INSTALL.md
- https://raw.githubusercontent.com/niels-emmer/agent-infra-<name>/main/API.md
- https://raw.githubusercontent.com/niels-emmer/agent-infra-<name>/main/AGENT-USAGE.md

Server: http://192.0.2.10:<port>/mcp  (MCP Streamable HTTP)
Auth:   Authorization: Bearer $<NAME>_MCP_TOKEN   (token in ~/.config/opencode/agent-infra.env)

Add it to my OpenCode MCP config as mcp.servers.<name> (type remote), then verify
with initialize + tools/list and call the `help` tool. Then make the usage rules
always-on: copy the block from AGENT-USAGE.md into my agent's global instructions.
For OpenCode, write it to `~/.config/opencode/instructions/agent-infra-<name>.md`
and add that path to the `instructions` array in `~/.config/opencode/opencode.json`.
For other hosts, append the delimited block to my global `AGENTS.md` (or `CLAUDE.md`
for Claude Code), replacing any existing block between the
`agent-infra:<name>:start` / `agent-infra:<name>:end` markers. Confirm the
instruction file is loaded and call `help`.
```

## Offboarding (mirror of onboarding — in every `INSTALL.md`)

1. **OpenCode:** remove `mcp.servers.<name>` from `~/.config/opencode/opencode.json`; delete the `<NAME>_MCP_TOKEN` line from `~/.config/opencode/agent-infra.env`; restart the OpenCode service.
2. **Usage rules:** delete `~/.config/opencode/instructions/agent-infra-<name>.md` and its path from the `instructions` array in `opencode.json`, or delete the block between `agent-infra:<name>:start` / `agent-infra:<name>:end` from `AGENTS.md` / `CLAUDE.md`; remove any installed skill copy.
3. **NanoClaw:** `ncl groups config remove-mcp-server --id <group-id> --name <name>`; delete the token file `<name>.token` from the group folder; sync `container.json`; restart the group.
4. **Keyward** (for every backend it fronts): remove the backend from `KEYWARD_BACKENDS` and delete `/run/secrets/<name>_token`; restart keyward. Scoped principals referencing `<backend>:*` are revoked or updated.
5. **Atlas:** unregister the service (`DELETE /v1/services/{id}`).
6. **Host:** `cd /home/deploy/docker/agent-infra-<name> && docker compose down`; delete the deploy dir; remove the data volume (`agent-infra-<name>-data`, where the service has one) and the image.
7. **Bookkeeping:** remove the rows from gbrain `notes/home-lan-services` and the `agent-infra-<name>` entry from the environment snapshot.

## Website

`site/index.html` + `site/styles.css` + `site/app.js` — static, no build, no external fonts or third-party scripts. One page: a hero that leads with the full-width banner, then the title, description, buttons, meta links and facts (no eyebrow); a catch-all Auto/Light/Dark theme switcher in the top bar; a configurator for the server address and agent, repeated in the **All-in-one** section; a section per project (name + tagline, what it does, why you'd want it, when the agent should use it, endpoint, repo + docs links, install prompt); an **All-in-one** section (the suite prompt + the one-line installer, both rewritten by the configurator); a moment → service table; conventions summary; footer. Pages via Actions (`.github/workflows/pages.yml`). Update the page in the same change that ships a project.

The theme switcher sets `data-theme="light"|"dark"` on `<html>` (persisted in `localStorage`, absent = Auto). CSS carries the dark token block twice — `:root[data-theme="dark"]` for an explicit choice and `@media (prefers-color-scheme: dark) :root:not([data-theme="light"])` for Auto; keep both in sync when changing tokens.

The configurator is progressive enhancement: without JavaScript the page keeps the default `192.0.2.10` / OpenCode prompts baked into the HTML (hidden configurator + a `<noscript>` note). With JavaScript, `site/app.js` validates the host (IPv4, IPv6 or hostname; no port, path or credentials) and rewrites every endpoint and install prompt in place, persists the choice in `localStorage` and the page URL (`?host=…&agent=…`), and shows the Copy buttons.

The page carries **two** configurator blocks — one in the services section, one in **All-in-one** (so a visitor who skips 01 still gets the right all-in-one prompt and one-line installer). They are found by `[data-configurator]` with per-block `data-config-*` hooks, share one state and one `#live-status` region, and must keep unique element ids. The copy's radios use `name="agent-aio"` (not `name="agent"`): a shared radio-group name would make arrow keys jump between the two sections. The prompt template has four framework variants (§Onboarding prompt) and always includes the deploy-first step. Tests: `node --test tests/site-app.test.js` (CI runs it in the `site` job).

**Cache busting:** asset references carry a 10-char SHA-256 content hash — `styles.css?v=<hash>`, `app.js?v=<hash>` — so a deploy never pairs new HTML with a browser-cached old CSS/JS (GitHub Pages sends `cache-control: max-age=600` and the asset URLs were otherwise unchanged between deploys). After editing either file, recompute its hash and update the `?v=` value; `tests/site-app.test.js` asserts both match. Ship HTML and asset changes in the same commit.

## gbrain / environment bookkeeping

- Build log: `notes/agent-infra-build-log` (append per milestone).
- Plan: `notes/agent-infra-plan` + `docs/PLAN.md`.
- Per service: update `notes/home-lan-services` (MCP servers + services tables), remember facts under entity `agent-infra`.
- Final: `@env` updates `~/.config/opencode/environment.json`; final verification + report.
