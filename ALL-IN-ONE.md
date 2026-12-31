# All-in-one — install the whole agent-infra suite

Ten MCP services, one host, one token file, one always-on usage contract. Anything below
works for one service or ten: the contract scales down.

- **Option A — one prompt for your agent.** The agent deploys every service that is not
  running, writes the tokens, registers the servers, installs the usage rules and finishes the
  atlas/keyward integrations. Works for OpenCode, NanoClaw, Claude Code and generic
  `AGENTS.md` hosts (the website's configurator rewrites the prompt per agent and host).
- **Option B — one terminal line** (OpenCode client only, for a suite that is already
  running): `scripts/install-all.sh` wires `opencode.json`, downloads the usage rules and
  never touches the server.

## Option A — the all-in-one prompt

Copy it into your agent (replace `192.0.2.10` with your server's LAN address; the website's
*Make the samples yours* configurator does that for you). Default, OpenCode:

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

What the agent does with it:

| Step | Where | Result |
| --- | --- | --- |
| Read `INSTALL.md`, `API.md`, `AGENT-USAGE.md`, `docs/DEPLOYMENT.md` per service | each service repo | the agent knows what each service is for and how to run it |
| Deploy containers + sidecars | host (`/home/<deploy>/docker/agent-infra-<name>`) | `agent-infra-<name>` healthy on its LAN port (8789–8798) |
| Generate tokens, write host `.env` (600) and `~/.config/opencode/agent-infra.env` (600) | host + client | `<NAME>_MCP_TOKEN` available to client and container |
| Register `mcp.servers.<name>` (remote, Bearer `{env:<NAME>_MCP_TOKEN}`) | `~/.config/opencode/opencode.json` | the agent can call the tools |
| Write `agent-infra-<name>.md` + add to the `instructions` array | `~/.config/opencode/instructions/` + `opencode.json` | the usage rules are always-on — the agent actually calls the services |
| Register in atlas and keyward | atlas / keyward | the suite knows itself; keyward can front the tokens |

The same prompt exists in other agent flavours — pick your agent in the site configurator
(NanoClaw via the shared stdio bridge, Claude Code via `claude mcp add --scope user` + user
`CLAUDE.md`, generic `AGENTS.md` host).

## Option B — one terminal line (OpenCode client)

```sh
curl -fsSL https://raw.githubusercontent.com/niels-emmer/agent-infra/main/scripts/install-all.sh \
  | bash -s -- --host 192.0.2.10
```

What it does — and only this:

1. For each of the ten services (or the `--services a,b` subset): requires `<NAME>_MCP_TOKEN`
   in the environment or in the tokens file — otherwise it prints `skip` and moves on.
2. Downloads that service's `AGENT-USAGE.md` into `~/.config/opencode/instructions/agent-infra-<name>.md`.
3. Backs up `opencode.json` (`opencode.json.bak-<timestamp>`), adds
   `mcp.servers.<name>` = `{type: "remote", url: "http://<host>:<port>/mcp", headers: {Authorization: "Bearer {env:<NAME>_MCP_TOKEN>"}, disabled: false}`
   and appends (or replaces) the matching `~/.config/opencode/instructions/agent-infra-<name>.md`
   entry in the `instructions` array.
4. Prints what was wired and what was skipped. It **never prints a token value**.

It is idempotent (running it twice changes nothing) and it does **not** deploy anything, create
tokens or touch the server — that is Option A's job (or the per-service `INSTALL.md` prompts).

Flags (`--help`):

| Flag | Default | Meaning |
| --- | --- | --- |
| `--host <host>` | `AGENT_INFRA_HOST` | server address or hostname (no scheme/port/path; IPv6 bare or bracketed) — required |
| `--services <a,b>` | all ten | wire only these services |
| `--tokens-file <path>` | `~/.config/opencode/agent-infra.env` | where to look for `<NAME>_MCP_TOKEN` lines |
| `--config <path>` | `~/.config/opencode/opencode.json` | the OpenCode config to update |
| `--instructions-dir <path>` | `~/.config/opencode/instructions` | where `agent-infra-<name>.md` is written |
| `--raw-base <url>` | `https://raw.githubusercontent.com/niels-emmer/agent-infra` | base for `AGENT-USAGE.md` (accepts `file://` for offline/tests) |
| `--skip-instructions` | off | do not download usage rules or touch the `instructions` array |

Exit codes: `0` at least one service wired; `1` none wired (no tokens) or `opencode.json`
invalid; `2` bad arguments.

Prerequisites: `node` (used to edit `opencode.json` safely) and `curl` (unless
`--skip-instructions`). Requires bash (the script is tested under bash 3.2 and 5).

## Verify the result

```sh
# config: ten remote servers + ten instruction files
node -e 'const c=require(process.env.HOME+"/.config/opencode/opencode.json"); console.log(Object.keys(c.mcp.servers)); console.log(c.instructions)'
ls ~/.config/opencode/instructions/agent-infra-*.md
# services reachable (example for shelf)
curl -fsS http://192.0.2.10:8795/healthz
```

Restart the OpenCode service from a fresh shell (`opencode service restart`) when convenient —
an already-running session keeps the old config until then.

## Undo

- **Option B only:** restore `opencode.json` from the `.bak-<timestamp>` file and delete the
  `agent-infra-*.md` files from `~/.config/opencode/instructions/`.
- **Per service (deployed):** follow that service's `INSTALL.md` → *Offboarding* (OpenCode
  entry + token line, usage-rules file/array entry, NanoClaw bridge entry, keyward backend +
  secret, atlas entry, host container/volume/image, gbrain/environment bookkeeping).

## Related

- `docs/AGENT-USAGE.md` — the combined usage contract (when to call which service) and how to
  install it into any agent host
- `docs/CONVENTIONS.md` — the uniform service contract every member follows
- `skills/agent-infra-services/SKILL.md` — the combined contract as an installable skill
