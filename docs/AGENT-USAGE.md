# Agent usage contract

Six MCP services, one job each — **being connected is not being used**. This page
tells an agent when to call which service, and how to make those rules stick in any
coding session.

The contract ships in three layers:

1. **MCP layer (universal).** Every service's `initialize` `instructions` and tool
   descriptions carry the when-to-use triggers, so any MCP host sees them as soon
   as the server is connected. `help` returns the full recipe.
2. **Always-on layer (recommended).** Each service repo has a root
   `AGENT-USAGE.md` wrapping its contract in
   `<!-- agent-infra:<service>:start -->` … `<!-- agent-infra:<service>:end -->`.
   Copy it into the agent's global instructions so the obligation is loaded before
   any tool call (see *Installing the rules*).
3. **Suite skill (optional).** [`skills/agent-infra-services/SKILL.md`](../skills/agent-infra-services/SKILL.md)
   is the combined contract as an installable skill for hosts that support skills.

Install only the services you run: each per-service `AGENT-USAGE.md` is
self-contained and covers only that obligation.

## Installing the rules

- **OpenCode (always-on):** save a service's `AGENT-USAGE.md` as
  `~/.config/opencode/instructions/agent-infra-<service>.md` and add that path to
  the `instructions` array in `~/.config/opencode/opencode.json`. Repeat per
  installed service (or copy one combined file listing the services you run).
- **AGENTS.md hosts (Codex, OpenCode, …):** append the delimited block to the
  user's global `AGENTS.md`, replacing any existing block between the
  `agent-infra:<service>:start` / `agent-infra:<service>:end` markers. For Claude
  Code use `CLAUDE.md`; for Gemini CLI use `GEMINI.md`.
- **Any MCP host:** nothing to install beyond connecting the server — the MCP
  `instructions` and tool descriptions already carry the triggers.
- **Skills hosts:** install
  [`skills/agent-infra-services/SKILL.md`](../skills/agent-infra-services/SKILL.md)
  into the host's skills directory.

## The services

### claimd — claim before touching shared state, release after

Repo: <https://github.com/niels-emmer/agent-infra-claimd> · contract:
[AGENT-USAGE.md](https://github.com/niels-emmer/agent-infra-claimd/blob/main/AGENT-USAGE.md)

- **Use when:** before editing files, creating a branch, deploying a stack, binding
  a port, or touching a device/db. Read-only queries need no lease.
- **Flow:** `claim(key, owner, reason, ttl_seconds)` with the narrowest key
  (`repo:<path>`, `branch:<repo>:<branch>`, `stack:<host>:<name>`,
  `port:<host>:<port>`, `device:<name>`, `db:<name>`) → work → `release(lease_id, owner)`
  in a `finally`. `renew` before the TTL expires on long tasks.
- **Rules:** `granted:false` → read `conflicts`; `await_claim` or stop — never
  steal. Never leave a lease behind.
- **Fallback:** say claimd is unavailable; do not pretend to hold a lease.

### atlas — LAN source of truth, read beside the local env snapshot

Repo: <https://github.com/niels-emmer/agent-infra-atlas> · contract:
[AGENT-USAGE.md](https://github.com/niels-emmer/agent-infra-atlas/blob/main/AGENT-USAGE.md)

- **Use when:** a task needs a LAN host, service, URL, port, domain, or "is it up?" —
  **before** guessing, probing blindly, or asking the user. Local tooling/paths
  stay in the host's own environment snapshot; atlas is live for the LAN.
- **Flow:** `list_services` → `get_service` → `check_health` / `resolve_domain` /
  `what_changed`.
- **Rules:** after adding or changing a LAN service, `register_service` with
  `health_url` (plain `http://…`); `auth_note` is informational — never secrets.
- **Fallback:** say atlas is unavailable and flag LAN facts as unverified.

### keyward — credentials and capability gate

Repo: <https://github.com/niels-emmer/agent-infra-keyward> · contract:
[AGENT-USAGE.md](https://github.com/niels-emmer/agent-infra-keyward/blob/main/AGENT-USAGE.md)

- **Use when:** a task needs another backend, an API key, or a connector — before
  searching for secrets or asking the user.
- **Flow:** `keyward_whoami` (principal + capabilities) → `keyward_backends`
  (allowed backends, token availability) → proxied tools
  `<backend>__<tool>` (e.g. `claimd__claim`, `atlas__get_service`,
  `signalhub__publish`, `blackbox__runs`, `browser-qa-mcp__inspect_page`).
- **Rules:** keyward injects upstream tokens server-side and audits every call
  (`GET /v1/audit`); capability denied or token missing → report the entry and ask
  the operator for a scoped principal. Never read token files.
- **Fallback:** say keyward is unavailable; do not read token files or bypass.

### signalhub — durable messages and waits

Repo: <https://github.com/niels-emmer/agent-infra-signalhub> · contract:
[AGENT-USAGE.md](https://github.com/niels-emmer/agent-infra-signalhub/blob/main/AGENT-USAGE.md)

- **Use when:** waiting for another agent, CI, a webhook or a long job (instead of
  sleep-polling); sending handoffs, blockers, findings, outcomes; catching up on
  events at session start or takeover.
- **Flow:** `events_since` / `wait_for_events` (carry `next_cursor`;
  `timeout_seconds` ≤ 25) ↔ `publish`.
- **Rules:** one fact per event, payload ≤ 16 KB, no secrets or personal data;
  `publish(type="agent.note", subject="<repo-or-task>", payload={from, to?,
  summary, ref?}, dedupe_key?)`; `topics()` shows what is flowing.
- **Fallback:** say signalhub is unavailable; use the host's messaging or report.

### blackbox — record the signals it cannot infer

Repo: <https://github.com/niels-emmer/agent-infra-blackbox> · contract:
[AGENT-USAGE.md](https://github.com/niels-emmer/agent-infra-blackbox/blob/main/AGENT-USAGE.md)

- **Use when:** after opening/merging a PR, a CI result, a deploy, or a notable
  decision/note — and before asking "what ran / what changed / what did it cost /
  who touched this path".
- **Flow:** `record_change(kind="pr"|"ci"|"deploy"|"note", repo, ref?, sha?,
  url?, title, summary, is_ai)`; queries `runs`, `changes`, `cost`,
  `who_touched(path)`, `timeline`.
- **Rules:** runs and commits sync automatically; **you** supply the rest.
  Idempotent by `change_uid`; set `is_ai: true` for AI-authored work; no secrets.
- **Fallback:** say blackbox is unavailable; do not invent ledger data.

### browser-qa-mcp — verify real pages before "done"

Repo: <https://github.com/niels-emmer/agent-infra-browser-qa-mcp> · contract:
[AGENT-USAGE.md](https://github.com/niels-emmer/agent-infra-browser-qa-mcp/blob/main/AGENT-USAGE.md)

- **Use when:** any UI change, rendered-page check, live deploy verification, or
  client-side bug — not for pure backend/CLI/library work.
- **Flow:** `inspect_page(url)` first → `a11y(url)` → `screenshot` / `evaluate` →
  `run_flow` for multi-step interactions. Check mobile (~390px) and desktop
  (~1280px) where layout matters.
- **Rules:** respect the SSRF policy (private ranges need `ALLOWED_CIDRS`; never
  bypass).
- **Fallback:** say "rendered check: not possible"; never claim a page was checked
  without it.

## Moment → service map

| Moment | Service | Call |
|---|---|---|
| Before editing / deploying / binding | claimd | `claim` → work → `release` |
| Need a LAN address / port / domain / health | atlas | `list_services` / `get_service` / `resolve_domain` / `check_health` |
| Need a key, backend, or connector | keyward | `keyward_whoami` / `keyward_backends` → `<backend>__<tool>` |
| Waiting / messaging / handoff | signalhub | `wait_for_events` / `publish` / `events_since` |
| PR, CI, deploy, or notable note | blackbox | `record_change`; query `runs` / `changes` / `timeline` |
| UI or live web page verification | browser-qa-mcp | `inspect_page` → `a11y` / `screenshot` / `run_flow` |
