---
name: agent-infra-services
description: "When to call the agent-infra suite MCP services and how to make their rules stick. USE FOR: claimd, atlas, keyward, signalhub, blackbox, browser-qa-mcp, shelf, visor, seer, runner, claim before editing, lease, LAN service catalogue, service health, key or backend or connector, credentials, agent messages, wait for events, handoff, run ledger, record PR/CI/deploy, cost, who touched, rendered page check, UI verification, browser QA, share a file or artifact, store a blob, human approval, consent, read container logs, tail logs, sandbox, run a command in a clean image, clean-room check. DO NOT USE FOR: services you have not connected (say they are unavailable instead)."
license: MIT
compatibility: opencode
---

# agent-infra services — use, don't just connect

Ten MCP services run on the home host; connect only the ones you run. Each service
also ships these triggers in its MCP `instructions`, tool descriptions, and a root
`AGENT-USAGE.md`. If a service is not connected, say so and use the fallback; never
pretend to have called it. **Never read, print, or ask for a token file** (`*.env`,
`service.json`).

## claimd — claim before touching shared state, release after

- Before editing a repo, creating a branch, deploying a stack, binding a port, or
  touching a device/db: `claim(key, owner, reason, ttl_seconds)` with the narrowest
  key (`repo:<path>`, `branch:<repo>:<branch>`, `stack:<host>:<name>`,
  `port:<host>:<port>`, `device:<name>`, `db:<name>`). `owner` =
  `<agent>:<session-id>` (e.g. `$OPENCODE_SESSION_ID`); keep `lease.id`.
- **Release in a `finally`**: `release(lease_id, owner)` — even on failure. Read-only
  queries need no lease. `renew` before the TTL expires (default 300 s) on long work.
- `granted:false` → read `conflicts`; use `await_claim` (≤30 s), pick another task,
  or stop and report the holder. Never steal. Check `who(key)` before long work.
- Via keyward: `claimd__claim`, `claimd__who`, `claimd__renew`, `claimd__release`,
  `claimd__await_claim`, `claimd__list_leases`.

## atlas — LAN source of truth, beside the local env snapshot

- Need a LAN host, service, URL, port, domain, or "is it up?": query atlas **first**
  — `list_services`, `get_service`, `resolve_domain(domain)`,
  `check_health(service | url)`, `what_changed(since?)`. Do not guess LAN addresses
  or DNS; do not ask the user until atlas has been checked.
- Local tooling/paths/versions live in the host's environment snapshot; atlas is
  live for the LAN. If they disagree, atlas wins for LAN facts.
- After adding/changing a LAN service: `register_service(name, url, host, port,
  health_url, description, tags, repo_url)`. `health_url` must be plain `http://…`;
  no secrets in `auth_note`. Before deploy/incident work: `check_health` the target
  and read `what_changed`.

## keyward — credentials and capability gate

- When a task needs another backend, an API key, or a connector: ask keyward before
  searching for secrets or asking the user — `keyward_whoami` (principal +
  capabilities), `keyward_backends` (allowed backends + token availability).
- Prefer proxied tools `<backend>__<tool>` (`claimd__claim`,
  `atlas__get_service`, `signalhub__publish`, `blackbox__runs`,
  `browser-qa-mcp__inspect_page`): tokens are injected server-side and every call
  is audited (`GET /v1/audit`).
- Capability denied or backend token missing → report the entry and ask the
  operator for a scoped principal; never read token files or work around it.

## signalhub — durable messages and waits

- Waiting for another agent, CI, webhook, or long job: `wait_for_events(after_id?,
  types?, subject?, timeout_seconds` ≤ 25`)` or `events_since(...)` (oldest first;
  carry `next_cursor`). Do not sleep-poll in a loop.
- Publish handoffs, blockers, findings and outcomes:
  `publish(type="agent.note", subject="<repo-or-task>", payload={from, to?,
  summary, ref?}, dedupe_key?)`. One fact per event; ≤ 16 KB; no secrets or PII.
- At session start or takeover: `events_since` for relevant `agent.*` / `ci.*` /
  `deploy.*`; `topics()` shows what is flowing.

## blackbox — record the signals it cannot infer

- Runs and commits sync automatically every 15 min; **you** supply the rest:
  `record_change(kind="pr"|"ci"|"deploy"|"note", repo, ref?, sha?, url?, title,
  summary, is_ai, ...)` after opening/merging a PR, CI result, deploy, or notable
  decision. Idempotent by `change_uid`; `is_ai: true` for AI-authored; no secrets.
- Query before asking "what ran / what changed / what did it cost / who touched
  this path": `runs`, `changes`, `cost`, `who_touched(path)`, `timeline`.
- After a deploy record `kind="deploy"` with the URL and health result.

## browser-qa-mcp — verify real pages before "done"

- For UI changes, rendered-page checks, web deployment verification, and
  client-side bugs (not pure backend/CLI/library work): `inspect_page(url)` first
  (status, console errors, failed requests) → `a11y(url)` → `screenshot` /
  `evaluate` → `run_flow` for multi-step interactions. Check mobile (~390px) and
  desktop (~1280px) where layout matters.
- Respect the SSRF policy (private ranges need `ALLOWED_CIDRS`; never bypass).
  Target the local dev server or the deployed URL.
- Unavailable → say "rendered check: not possible"; never claim a page was checked.

## shelf — the shared place for files

- A file must outlive the tool response or be shared between agents/sessions
  (screenshots, diagrams, PDFs, tarballs): `put_blob(content_base64, filename?,
  content_type?, labels?, ttl_seconds?, owner?)` → `{sha256, url, created}`; hand the
  `sha256` or `url` on. Fetch with `get_blob(sha256, include_content?)` (content inline
  only ≤ 1 MiB), browse with `list_blobs`, remove with `delete_blob`, check quota with
  `stats`. Large uploads: `PUT /v1/blobs` (raw bytes).
- Content-addressed: the same bytes always get the same sha256 (`created: false` repeats).
- Never store secrets — every token holder can read any blob; labels/filenames are not
  private. Downloads are attachments; HTML/SVG/XML are served as `application/octet-stream`.

## visor — ask the human before the irreversible step

- Before a risky or irreversible action (push, deploy, publish, spend, delete):
  `request_approval(action, owner, reason?, detail?, ttl_seconds?)` → `await_approval(id)`
  (≤ 25 s per wait; re-await or check again) → do exactly the approved action on
  `approved`; on `denied`/`expired`/`cancelled` stop and report who decided.
- `verify_approval(id, action, detail?)` proves the exact action was approved (sha256
  fingerprint). Never put secrets in action/detail/reason. Anyone with the token can
  decide — the human path is `visor decide <id> approved|denied --by <name>` (ntfy push
  when configured); a pending request is not an approval.
- Unavailable → say so; never treat silence as approval.

## seer — what is the container actually saying

- A container is misbehaving, crash-looping or returning 5xx: `list_sources()` →
  `errors(container, since_seconds?)` → `tail(container, lines?, grep?)` →
  `search(container, pattern, since_seconds?)`. Read the log before guessing from source.
- Read-only: seer never writes, restarts or mutates a container; it is not for exec.
  Logs may contain secrets — do not paste log content into public places or commits.
  Output is capped (`lines` ≤ 2000, 256 KiB, `truncated: true`); regexes ≤ 200 chars.
- Unavailable → read logs another way (or ask) and report the gap; never claim a log line
  you did not see.

## runner — one command in a clean sandbox

- Verify behaviour on a clean base image or run an untrusted snippet in isolation:
  `images()` (allowlist + limits) → `run(image, cmd, stdin?, env?, files?,
  timeout_seconds?, owner?)` → read `exit_code`, `stdout`, `stderr`; `list_runs` /
  `get_run` for the ledger. `stdin` arrives as `/work/.runner-stdin`; `files` under `/work`.
- `image` must be an exact match in `images().allowed` (pre-pulled; runner never pulls);
  `cmd` is an argv array (no shell); the container has no network, no mounts, all caps
  dropped, is capped and always deleted. Never put secrets in cmd/env/files/stdin — `cmd`
  is recorded in the ledger.
- Unavailable → say so; never pretend to have run anything.

## Moment → service map

| Moment | Service | Call |
|---|---|---|
| Before editing / deploying / binding | claimd | `claim` → work → `release` |
| LAN address / port / domain / health | atlas | `list_services` / `get_service` / `resolve_domain` / `check_health` |
| Key, backend, or connector | keyward | `keyward_whoami` / `keyward_backends` → `<backend>__<tool>` |
| Waiting / messaging / handoff | signalhub | `wait_for_events` / `publish` / `events_since` |
| PR, CI, deploy, or notable note | blackbox | `record_change`; query `runs` / `changes` / `timeline` |
| UI or live web page verification | browser-qa-mcp | `inspect_page` → `a11y` / `screenshot` / `run_flow` |
| A file must outlive the response or be shared | shelf | `put_blob` → `get_blob` / `list_blobs` |
| A risky step needs a human yes | visor | `request_approval` → `await_approval` → `verify_approval` |
| A container is failing — what is it logging? | seer | `errors` / `tail` / `search` |
| Run a command in a clean image or untrusted code | runner | `run(image, cmd, …)` → `list_runs` |
