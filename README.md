# agent-infra

Agent-facing infrastructure for a self-hosted LAN: ten small MCP services that do the work **agents** need to do safely — coordinate shared resources, discover services, broker credentials, ferry events, keep an audit trail, keep the files, ask the human, read the logs and run a clean sandbox — nine in Rust plus the shared browser QA service (TypeScript — Node 22 + Playwright).

Built for the OpenCode coding environment and the NanoClaw agent team. Nobody opens a UI: every service is an MCP server over Streamable HTTP plus an OpenAPI-described HTTP API, LAN-only and bearer-token protected.

**Website:** <https://niels-emmer.github.io/agent-infra/>

## The suite

| Project | Port | What it does | Repo |
| --- | --- | --- | --- |
| **claimd** | 8789 | Claim & lease broker — mutual exclusion for repos, ports, stacks, devices | <https://github.com/niels-emmer/agent-infra-claimd> |
| **atlas** | 8790 | Service catalogue + health oracle — what exists, where, is it up | <https://github.com/niels-emmer/agent-infra-atlas> |
| **keyward** | 8791 | Capability gateway — one front door to the sibling MCP servers, tokens injected server-side | <https://github.com/niels-emmer/agent-infra-keyward> |
| **signalhub** | 8792 | Durable event inbox — MQTT + GitHub + agent events with cursors | <https://github.com/niels-emmer/agent-infra-signalhub> |
| **blackbox** | 8793 | Agent run & change ledger — what agents did, changed, cost | <https://github.com/niels-emmer/agent-infra-blackbox> |
| **browser-qa-mcp** | 8794 | Shared headless-browser QA — inspect pages, screenshots, a11y, JS eval, flows (TypeScript; Node 22 + Playwright) | <https://github.com/niels-emmer/agent-infra-browser-qa-mcp> |
| **shelf** | 8795 | Content-addressed blob store — sha256-keyed files with TTLs, labels and a byte quota | <https://github.com/niels-emmer/agent-infra-shelf> |
| **visor** | 8796 | Durable approval broker — human-in-the-loop consent with an ntfy push, a waiting agent and a fingerprint | <https://github.com/niels-emmer/agent-infra-visor> |
| **seer** | 8797 | Read-only container log query — tail, grep, search and errors via a GET-only docker proxy | <https://github.com/niels-emmer/agent-infra-seer> |
| **runner** | 8798 | Clean-image sandbox executor — one command in a disposable container, network-none and capped | <https://github.com/niels-emmer/agent-infra-runner> |

## Shared conventions

Every service follows the same shape (see [docs/CONVENTIONS.md](docs/CONVENTIONS.md)):

- `GET /healthz` → `{ "status": "ok", "version": "…", "uptime_s": N }` — the only unauthenticated path.
- `POST /mcp` — MCP Streamable HTTP (stateless JSON-RPC 2.0), bearer token.
- `GET /openapi.json` — OpenAPI 3.1 with `x-mcp-tools` (bearer token).
- `Authorization: Bearer <token>`; server reads `MCP_TOKEN_FILE` (wins) or `MCP_TOKEN`, fail-closed.
- LAN-only host binding, non-root read-only container, own Docker network.
- Same `INSTALL.md` "ask your agent to install it" prompt on every repo and on the site.

Shared Rust crate: [`kit/`](kit) (`agent-infra-kit`) — axum + rmcp + rusqlite scaffold (used by the nine Rust services; browser-qa-mcp is TypeScript/Node + Playwright and uses no kit, but follows the same HTTP/auth/MCP/container contract, naming, onboarding and offboarding).

## All-in-one: install the whole suite

Every service stands alone, but they are built to run together — ten MCP servers on one host, one token file, one always-on usage contract. Two ways in:

**1. Hand the whole job to your agent.** Paste this prompt — it deploys what is not running, writes tokens, registers every server, installs the usage rules and finishes with the atlas/keyward integrations:

```
Install the whole agent-infra suite for me and connect it to my OpenCode agent.

Read these first:
- https://raw.githubusercontent.com/niels-emmer/agent-infra/main/ALL-IN-ONE.md
- https://raw.githubusercontent.com/niels-emmer/agent-infra/main/docs/CONVENTIONS.md
- https://raw.githubusercontent.com/niels-emmer/agent-infra/main/docs/AGENT-USAGE.md

Server: 192.0.2.10  (ten MCP services, one port each):
claimd 8789, atlas 8790, keyward 8791, signalhub 8792,
blackbox 8793, browser-qa-mcp 8794, shelf 8795, visor 8796,
seer 8797, runner 8798

Each service is its own public repo niels-emmer/agent-infra-<name> with
INSTALL.md, API.md, AGENT-USAGE.md and docs/DEPLOYMENT.md; raw files live at
https://raw.githubusercontent.com/niels-emmer/agent-infra-<name>/main/.

For every service, in this order:
1. Read its INSTALL.md and docs/DEPLOYMENT.md. Deploy it on my server at 192.0.2.10
   if it is not already running there.
2. Generate its bearer token (openssl rand -hex 32); store it in the host .env
   and as $<NAME>_MCP_TOKEN in the client's environment (OpenCode:
   ~/.config/opencode/agent-infra.env, mode 600).
3. Add it to my OpenCode MCP config as mcp.servers.<name> (type remote).
4. Save its AGENT-USAGE.md block to
   ~/.config/opencode/instructions/agent-infra-<name>.md and add that path to
   the `instructions` array in ~/.config/opencode/opencode.json.
5. Verify with initialize + tools/list and call the `help` tool.

After all services:
- Deploy nothing that is already healthy; reuse a service that is already running.
- Register every service in atlas and keyward (see docs/AGENT-USAGE.md).
- Keep the usage rules always-on — they are what makes the agent actually call
  these services: connected is not used.
- Report what is running, what is not, and anything you could not verify.
```

**2. Or one terminal line** (client-side: wires an already-running suite into OpenCode once the tokens are in `~/.config/opencode/agent-infra.env`):

```sh
curl -fsSL https://raw.githubusercontent.com/niels-emmer/agent-infra/main/scripts/install-all.sh \
  | bash -s -- --host 192.0.2.10
```

The script is idempotent: it adds each `mcp.servers.<name>` entry (Bearer `{env:<NAME>_MCP_TOKEN}`), writes each service's `AGENT-USAGE.md` to `~/.config/opencode/instructions/agent-infra-<name>.md`, adds those paths to the `instructions` array, backs up `opencode.json` first, skips any service whose token is missing (never printing a token value) and does not deploy anything. `--help` lists the flags (`--services`, `--skip-instructions`, `--config`, `--tokens-file`, …). Full guide — including the other agent hosts, verification and offboarding: [ALL-IN-ONE.md](ALL-IN-ONE.md).

## How to ask your agent to install a service

Each project page on the [website](https://niels-emmer.github.io/agent-infra/) and each repo's `INSTALL.md` carries the same copy-paste prompt (all ten services; addresses use `192.0.2.10` as a placeholder for your server's LAN IP). The website's configurator takes your server address and agent (OpenCode, NanoClaw, Claude Code, or a generic `AGENTS.md` host) and rewrites every endpoint and prompt live — the generated prompt also deploys the service with `docs/DEPLOYMENT.md` if it is not running yet. Default example (OpenCode):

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

## Agent usage contract

Connected is not used. Every service ships its **when-to-use** triggers in three places:

1. **MCP layer (universal)** — `initialize.instructions` and the tool descriptions, so any MCP host sees them as soon as the server is connected; `help` returns the full recipe.
2. **Always-on layer** — a root `AGENT-USAGE.md` per service (wrapped in `<!-- agent-infra:<name>:start -->` / `<!-- agent-infra:<name>:end -->` markers) that the install prompt merges into the user's global instructions (OpenCode `instructions` array or `AGENTS.md` / `CLAUDE.md`).
3. **Suite skill (optional)** — [`skills/agent-infra-services/SKILL.md`](skills/agent-infra-services/SKILL.md) as one installable skill.

The combined contract and install instructions: [docs/AGENT-USAGE.md](docs/AGENT-USAGE.md).

## Offboarding

Every `INSTALL.md` ends with an **Offboarding** section — the mirror of onboarding: remove the OpenCode server entry and token, the usage-rules file/block, the NanoClaw bridge entry and token file, the keyward backend and token file, the atlas entry, the host container/volume/image, and the gbrain/environment bookkeeping. The shared checklist is in [docs/CONVENTIONS.md](docs/CONVENTIONS.md#offboarding-mirror-of-onboarding--in-every-installmd); [ALL-IN-ONE.md](ALL-IN-ONE.md) covers removing the whole suite.

## Development

```sh
cd kit && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
node --check site/app.js && node --test tests/site-app.test.js tests/install-all.test.js
```

## Plan

The build plan and settled decisions: [docs/PLAN.md](docs/PLAN.md).

## License

MIT — see [LICENSE](LICENSE).
