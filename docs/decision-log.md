# Decision log — agent-infra

## 2026-12-26 — suite created

- **Decision:** build five separate Rust MCP services (claimd, atlas, keyward, signalhub, blackbox) in their own repos instead of one monolith.
- **Why:** each has distinct lifecycle, data store and audience; one repo per service keeps commits, CI and release gates independent, as required. Shared behaviour lives in a single crate (`agent-infra-kit`) pinned by git tag.
- **Rejected:** a monorepo with five binaries (heavier CI, all-or-nothing releases).
- **Rejected:** Python/Node for the daemons — Rust gives small containers and reuses the existing `mcp-todolist` rmcp/axum/rusqlite pattern. (`browser-qa-mcp` is Node because Playwright is the right tool there; it is not part of this suite.)

## 2026-12-26 — naming and website

- **Decision:** repos `agent-infra-<name>`, suite/site repo `agent-infra`, site at <https://niels-emmer.github.io/agent-infra/>.
- **Why:** user choice (`agent-infra-` prefix; `lan-` rejected). A project Pages repo keeps the personal `niels-emmer.github.io` landing page untouched.
- **Rejected:** publishing into the personal site; a site-only repo.

## 2026-12-26 — auth model

- **Decision:** per-service bearer token (`MCP_TOKEN_FILE` wins, else `MCP_TOKEN`; fail-closed), client env `<NAME>_MCP_TOKEN` in `~/.config/opencode/agent-infra.env`.
- **Why:** matches `browser-qa-mcp`, `hamcp` and `mcp-todolist`; least privilege per service; Keyward can later front them for capability-scoped tokens.
- **Rejected:** one shared suite token (weaker isolation); building auth on Keyward from day one.

## 2026-12-26 — hosting and exposure

- **Decision:** all five on `server` (192.0.2.10), LAN-IP-only host binds on ports 8789–8793, own Docker networks, no nginx-proxy-manager/public exposure.
- **Why:** matches the existing MCP servers (LAN-only), avoids accidental internet exposure; agents on Mac + workstation reach the server over the LAN.
- **Note:** port 8788 is taken by the separate `browser-qa-mcp`; 8787 is workstation's `nanoclaw-cyd-monitor`.

## 2026-12-26 — website tech

- **Decision:** hand-written static HTML/CSS (`site/index.html`, `site/styles.css`) deployed by GitHub Actions Pages.
- **Why:** no build step, fast, honouring the "one page describing each" scope; matches the portfolio's static-pages preference.
- **Rejected:** mdBook, Astro.

## 2026-12-26 — integration boundary

- **Decision:** standalone repos; read-only reads of server metadata (docker via restricted socket-proxy, nginx-proxy-manager SQLite snapshot, MQTT subscribe) are allowed; no edits to existing services/repos. Agent-config registration and gbrain/environment updates are part of "done".
- **Why:** keeps blast radius small during an unattended multi-project build; user choice.

## 2026-12-26 — build/execution order and unattended rule

- **Decision:** build claimd → atlas → keyward → signalhub → blackbox; after the plan the same session executes the whole plan unattended without asking, stopping only on a blocking failure or a genuine fork. Public MIT repos are created and pushed after gates pass without a per-repo confirmation.
- **Why:** user choice in the grilling rounds.

## 2026-12-26 — public repo + licence

- **Decision:** every repo public under `niels-emmer`, MIT licence, `main` branch; tag `v0.1.0` + GitHub release per project.
- **Why:** existing public repos (mcp-todolist, protonbridge-mcp, dendrite-admin-mcp) are MIT.

## 2026-12-26 — progress reporting

- **Decision:** gbrain build-log page + CYD panel presence/rows + ntfy on milestones/blockers.
- **Why:** user choice; aligns with the CYD desk-panel rules and gbrain memory conventions.

## 2026-12-26 — final phase: NanoClaw registration, environment snapshot, verification

- **NanoClaw (workstation, group Marvin / agent-dm):** all five services are registered as SSE-free **stdio bridges**, not the plain `type: http` entries the plan sketched. Reason: the group container runs opencode 1.4.17, which keys remote MCP `Authorization` headers per host — two remote servers on 192.0.2.10 collide (the second receives the first's / dendrite-admin's bearer token; documented in the environment conventions). One generic bridge `groups/agent-dm/scripts/agent-infra-mcp-stdio.mjs` (env `AGENT_INFRA_MCP_NAME`, `AGENT_INFRA_MCP_URL`, `AGENT_INFRA_MCP_TOKEN`, `NO_PROXY=192.0.2.10`) plus `<name>.token` files (0600) mirrors the working browser-qa-mcp bridge. Entries were added to the NanoClaw DB via `ncl groups config add-mcp-server` (command `node`) and `container.json` was regenerated from the DB (backup `container.json.bak-2026-12-26`). Verified from inside the running container that all five bridges connect; config takes effect at the next group restart / session start (live container not restarted).
- **environment.json:** repaired a JSON syntax break (four entries written as `"key": "value"` inside an array) and added `services.agent-infra-{claimd,atlas,keyward,signalhub,blackbox}`.
- **Suite verification (2026-12-26):** all five `/healthz` 200, `/mcp` 401 (no/wrong token), `/openapi.json` 401/200, tool counts 7/7/30/6/7, one real tool call per service (incl. keyward proxy), LAN-only listeners, hardened containers, six public repos CI green, site 200 with 5 sections. Server disk 96% (3.9 GB free) — prune images.
- **Follow-ups:** expose SignalHub GitHub webhook via NPM; wire Keyward beyond the suite; Blackbox NanoClaw session ingest (v1.1); prune server docker images.

## 2026-12-27 — browser-qa-mcp joins the suite (sixth member)

**Context:** the five Rust services shipped 2026-12-26. `browser-qa-mcp` (built the same day, before the suite) is a shared headless-browser QA MCP service on the same server, LAN-only, bearer-token, same `/healthz` + `/openapi.json` + `/mcp` surface, hardened container, with its own threat model and docs. The original grilling excluded it from the suite.

**Decision:** add `browser-qa-mcp` as the **sixth member** of agent-infra, as a documented exception.
- **Why it fits:** it is exactly the suite's purpose — infrastructure for agents, not people: a shared capability (verify web pages) served over the same MCP rail, on the same host, with the same auth and container posture. It is also the natural QA tool for the suite's own site.
- **What differs (documented in CONVENTIONS):** TypeScript/Node 22 + Playwright instead of Rust; no `agent-infra-kit`; port 8788 (outside the 8789–8793 block); names stay `browser-qa-mcp` for repo, container, image, network and deploy dir; token env `BROWSERQA_MCP_TOKEN` stays in `~/.config/opencode/browserqa.env`; opencode key stays `browser-qa-mcp`; NanoClaw registration stays the stdio bridge `browserqa-mcp-stdio.mjs`.
- **What changed:** local folder renamed `~/repositories/browser-qa-mcp` → `~/repositories/agent-infra-browser-qa-mcp`; `INSTALL.md` added to the repo (suite-style prompt) with README/AGENTS/CHANGELOG suite notes; suite README + CONVENTIONS identity table + PLAN amendment + this entry; site updated to six services with a browser-qa-mcp section (TypeScript badge, port 8788) and the lede/description/status wording changed from five to six.
- **Not changed on purpose:** the GitHub repo name (`niels-emmer/browser-qa-mcp`), container/image/network/deploy-dir names, opencode key, token env var and token file — renaming them would break existing links and registrations for no operational gain. `gh repo rename agent-infra-browser-qa-mcp` is a one-command follow-up if the prefix is wanted (GitHub redirects the old URL).
- **Not done (follow-ups):** keyward does not front browser-qa-mcp (it fronts the four Rust siblings); atlas still catalogues it from Docker discovery only (no manual MCP entry with repo_url); the repo has no git tag/release yet (package.json is 0.1.0).

## 2026-12-27 — docs and site generalized for public consumption

- **Decision:** replace environment-specific identifiers across the public docs, site, code defaults and git history with neutral placeholders (`server`, `workstation`, `deploy`, `192.0.2.10`, `192.168.0.0/16`); keep the public GitHub handle and site URLs.
- **Why:** the README, site and history had been published with internal LAN addresses, hostnames and usernames.
- **Note:** published history, tags, stale workflow artifacts and caches were rewritten/removed so the old values no longer resolve on GitHub.

## 2026-12-27 — browser-qa-mcp fully integrated (second pass): names, variables, port 8794, contract gaps, onboarding/offboarding

**Context:** the first pass (2026-12-27) added browser-qa-mcp as a suite member but deliberately kept its old repo name, container names, token env (`BROWSERQA_MCP_TOKEN` in `browserqa.env`) and port 8788. The owner asked for full integration — same repo name convention, same internal/external variables, same onboarding/offboarding, alike wherever technically feasible.

**Decision (executed):**
- **Repo:** renamed `niels-emmer/agent-infra-browser-qa-mcp` (GitHub redirects the old URL); local folder `~/repositories/agent-infra-browser-qa-mcp`; topics added; first tag `v0.1.0` + release; version stays 0.1.0.
- **Names:** container `agent-infra-browser-qa-mcp`, image `agent-infra-browser-qa-mcp:latest`, network `agent-infra-browser-qa-mcp-net`, host deploy dir `/home/zaph0d/docker/agent-infra-browser-qa-mcp`; compose aligned (no `build:` stanza, `BIND_HOST: "0.0.0.0"`, `${LAN_IP:?set LAN_IP in .env}:${PORT:-8794}:8794`); Playwright specifics kept (`init: true`, mem 1g, pids 256, tmpfs /tmp 256m, node fetch healthcheck, Chromium in image, no volume).
- **Port:** 8788 → **8794** (suite now 8789–8794 contiguous). opencode.json, NanoClaw bridge, atlas, keyward, host `.env`, docs, site all updated; old port closed.
- **Token:** client env `BROWSER_QA_MCP_TOKEN` in `~/.config/opencode/agent-infra.env` (same token value; `browserqa.env` retired and its `~/.zshenv` block removed); opencode read-deny policy switched from `*browserqa.env` to `*agent-infra.env`. Server env names unchanged (`MCP_TOKEN`/`MCP_TOKEN_FILE`, `PORT`, `BIND_HOST`, `PUBLIC_BASE_URL`, `LAN_IP`, policy/limit vars).
- **Contract gaps closed in code:** `GET /` service info JSON; `help` tool (6 tools: help, inspect_page, screenshot, evaluate, a11y, run_flow); non-empty `initialize.instructions`; 401 body `{"error":"unauthorized","message":"a valid Authorization: Bearer token is required"}` (still no `WWW-Authenticate`); tests 62 → 64.
- **Integrations:** keyward backend `{"name":"browser-qa-mcp","url":"http://<LAN_IP>:8794/mcp","token_file":"/run/secrets/browser-qa-mcp_token"}` (compose `KEYWARD_BACKENDS` URLs and token-dir mount now interpolate `${LAN_IP}` / `${KEYWARD_TOKENS_DIR}`; token files are 0644 in the tokens dir); atlas manual MCP entry at `:8794` (stale 8788 docker entry removed); NanoClaw switched from its own `browserqa-mcp-stdio.mjs` bridge to the shared `agent-infra-mcp-stdio.mjs` with `AGENT_INFRA_MCP_*` env and `browser-qa-mcp.token` (old script/token removed; config takes effect at next group restart).
- **Onboarding/offboarding:** `INSTALL.md` prompt now matches the suite exactly (agent-infra wording, `agent-infra-browser-qa-mcp` URLs, `$BROWSER_QA_MCP_TOKEN` in `agent-infra.env`, verify with `help`); every service's `INSTALL.md` (all six) gained an **Offboarding** section and CONVENTIONS gained the shared checklist.
- **Site:** browser-qa-mcp section links/port/prompt updated; "predates the suite / documented exception" wording removed (only the stack note remains: TypeScript/Node + Playwright).


## 2026-12-28 — agent usage contract (MCP layer + AGENT-USAGE.md + install prompt)

**Context:** the six services were connected to the workstation's OpenCode sessions but no instruction told agents *when* to call them, so they went unused (claimd never claimed, blackbox got no PR/CI/deploy signals, browser-qa-mcp was skipped on UI work).

**Decision — three layers, per-service ownership, no cross-service coupling:**
1. **MCP layer (universal):** every service's `initialize.instructions`, `help` (`## When to use`) and tool descriptions state *when to call*; this reaches any MCP host with zero extra install. Tool descriptions are the one surface every MCP client delivers to the model.
2. **Always-on layer (install-time):** each service repo ships a root `AGENT-USAGE.md` wrapped in `<!-- agent-infra:<name>:start -->` / `<!-- agent-infra:<name>:end -->` markers with the same triggers and tool flow; `INSTALL.md`'s prompt (and the site prompt) tells the installing agent to make it permanent — OpenCode: `~/.config/opencode/instructions/agent-infra-<name>.md` + add to `opencode.json` `instructions`; other hosts: append the delimited block to global `AGENTS.md` (or `CLAUDE.md` for Claude Code), replacing any existing block. Users installing one service get only that service's obligation; offboarding removes the file/block.
3. **Suite layer:** `docs/AGENT-USAGE.md` combines the contract and install instructions; `skills/agent-infra-services/SKILL.md` is an optional combined skill. Skills are model-invoked, so they complement but do not replace the always-on layer.

**Rejected:** README-only (agents only read it if pointed at); skill-only (not guaranteed to fire for "claim before editing"); umbrella-only instructions (users who install one service never see them); automatic global-instruction edits by the service (no host access at runtime).

**Invariant:** MCP `instructions` / tool descriptions / `help` / `AGENT-USAGE.md` / `INSTALL.md` / site prompt / this doc and `CONVENTIONS.md` change together when a trigger or tool changes.

## 2026-12-28 — website refresh: what/why/when cards + install configurator

**Context:** the page listed the six services and a quick install prompt per card, but did not say what each service does or why you would want it; every sample hard-coded `192.0.2.10` and the OpenCode prompt (NanoClaw needs the stdio bridge, other hosts use their own config), and there was no deploy step.

**Decision:**
- **Card structure:** what it does → why you'd want it (the problem it removes, in a callout) → when your agent uses it (the AGENT-USAGE triggers) → repo/docs/AGENT-USAGE links + endpoint → copyable prompt. New "When your agent reaches for which" moment → service table (stacked cards under 680 px).
- **Configurator above the cards:** server address (IPv4/IPv6/hostname, validated; no port/path/credentials) + single-select agent (OpenCode, NanoClaw, Claude Code, generic AGENTS.md host). Rewrites every `.endpoint` and every prompt live; persists in `localStorage` and `?host=…&agent=…`; Reset to defaults.
- **Prompt template:** one `buildPrompt()` in `site/app.js`; read list adds `docs/DEPLOYMENT.md` and a deploy-first sentence ("Deploy it on my server at <host> if it is not already running there"); framework blocks: OpenCode (`mcp.servers.<name>` + `instructions` array), NanoClaw (shared stdio bridge + `ncl groups config add-mcp-server`, deliberately not a plain type:http entry), Claude Code (`claude mcp add --transport http --scope user` + user-level `CLAUDE.md`), generic (`AGENTS.md` + host's own MCP config).
- **First-party JS only:** `site/app.js`, no build, no external fonts/scripts/trackers. Default OpenCode + `192.0.2.10` prompts stay baked in `index.html` for no-JS; `tests/site-app.test.js` asserts they equal `buildPrompt()` and that every generated prompt line fits the desktop block.
- **Visual refresh:** kept the cream/amber identity, banner and icons; tightened hero/lede width, section rhythm, card anatomy, prompt bar + copy button, focus rings, dark-mode styles.

**Rejected:** multi-select tabs per card (single agent per prompt is simpler; the address and agent are the only variables), per-card hand-written prompt copies (drift), horizontal-scroll-only mobile table (unreadable clipping), a backend/templating step (Pages is static).

**Note:** `docs/CONVENTIONS.md` §Website + §Onboarding prompt and `AGENTS.md` record the app.js exception and the baked-prompt invariant; CI's `site` job runs `node --check` and the Node tests.

## 2026-12-28 — website polish + theme switcher

- **Decision:** add a right-aligned Auto / Light / Dark theme switcher on the same row as the hero meta links (`data-theme` on `<html>`, persisted in `localStorage`; Auto removes the attribute and follows `prefers-color-scheme`). Polish pass on spacing/type/accents: `main > section` rhythm, coherent micro-label style, shorter gradient accent bar under h2, custom bullet dots, control heights aligned in the configurator, pill grid 2×2 under 480 px, inline-flex pill buttons equal to the address input height, group/label instead of `fieldset`/`legend` for the agent picker.
- **Why:** the user accepted the content and asked for coherent spacing across elements, improved fonts/accents, and a theme switcher inline with the hero buttons.
- **Note:** CSS dark tokens live in two blocks (explicit `data-theme="dark"` and the Auto media query) — noted in `docs/CONVENTIONS.md` §Website; `tests/site-app.test.js` asserts both exist and the switcher structure. `site/app.js` runs in `<head>` without `defer` so the stored theme applies before first paint.

## 2026-12-28 — cache-bust site assets by content hash

- **Issue:** after the polish deploy the live page paired the new HTML with a cached old `styles.css`/`app.js` in a returning browser (GitHub Pages `cache-control: max-age=600`, unchanged asset URLs): theme switcher unstyled, wrapping, and inert. Fresh browser-qa contexts never hit the cache.
- **Decision:** reference `styles.css?v=<10-char sha256>` and `app.js?v=<10-char sha256>` in `site/index.html`; `tests/site-app.test.js` asserts both hashes match the files, so any edit without bumping fails CI. Recorded in `docs/CONVENTIONS.md` §Website and `AGENTS.md`.
- **Note:** HTML itself can still be cached ~10 min; a reload picks up the hashed asset URLs.

## 2026-12-31 — four new services (shelf, visor, seer, runner) + all-in-one install

**Context:** the six-service suite (claimd, atlas, keyward, signalhub, blackbox, browser-qa-mcp) is in use and
the remaining agent workflow gaps were: shared files (every service produces artefacts that only live in tmp
dirs or a 1 MiB tool response), human consent for irreversible steps (chat / blocking CYD ask; no record, no
proof), reading container logs (ssh + docker logs by hand), and a clean-room sandbox for code that is not
public (kluis is PUBLIC-only).

**Decision:** add four services on the same contract (ports 8795–8798, own repos, golden file set,
`kit-v0.1.2` unchanged, golden prompt), and ship an all-in-one install page/section.

- **shelf** — content-addressed (sha256) blob store: SQLite metadata + `/data/blobs/<sha>`; quota instead of
  eviction; TTL 1–30 days; attachment-only downloads with `CSP: sandbox`; only inline-safe content types keep
  their stored type (HTML/SVG/XML → `application/octet-stream`); `PUT /v1/blobs` (raw, cap `MAX_BLOB_BYTES`
  + 4 KiB) and `POST /v1/blobs` (JSON base64, 2 MiB); MCP `get_blob` inlines only ≤1 MiB. Rejected: name-keyed
  store, LRU eviction, rendering stored content.
- **visor** — durable approval broker: SQLite state machine (`pending → approved|denied|cancelled|expired`),
  fingerprint `sha256(action + "\n" + detail)` verified by `verify_approval`, `await_approval` ≤25 s chunks,
  `MAX_PENDING` cap, optional ntfy push (body carries id/action/owner/reason only — never `detail`; background
  with timeout; request never fails on it) + pull queue (`list_approvals`). Rejected: signalhub coupling,
  pull-only, a separate human identity (token = authority; CLI is the human path). Risks recorded AR-1..AR-4.
- **seer** — read-only log query via a GET-only `docker-socket-proxy` sidecar (`CONTAINERS=1`, `POST=0`),
  stateless (no SQLite/volume — documented deviation), strict frame demux with raw-text fallback, timestamp
  strip, regex filter (`regex` crate ≤200 chars), `errors` preset, caps (2000 lines / 256 KiB newest-kept).
  `GET`/`DELETE /mcp` explicitly 405 (rmcp's streamable service answers 400 otherwise).
- **runner** — sandbox executor via a dedicated write-capable containers-only proxy sidecar (`CONTAINERS=1`,
  `POST=1`). `RUNNER_IMAGES` required (fail-closed, pre-pulled); container spec is a pure tested function
  (`spec.rs`) — network none, cap_drop ALL, no-new-privileges, memory/nano-cpus/pids, LogConfig none, tmpfs,
  uid 10001, no binds/ports/devices; `cmd` argv (no shell), literal `env`, `files` tar via
  `PUT /containers/{id}/archive` into `/work`, `stdin` as `/work/.runner-stdin` (no hijacked attach through
  the proxy); poll inspect → kill on deadline → logs demux → always delete; SQLite ledger without
  stdout/stderr. Rejected: mounting the socket into runner, passing raw Docker JSON, pulling images.
- **All-in-one install:** `ALL-IN-ONE.md` + README section + site section with (a) one prompt
  (`buildAllInOne` in `site/app.js`) that deploys, wires and integrates the whole suite for OpenCode,
  NanoClaw, Claude Code or a generic AGENTS.md host, and (b) `scripts/install-all.sh` — an idempotent,
  OpenCode-client-only installer (`mcp.servers.<name>`, `AGENT-USAGE.md` → instruction files, `instructions`
  array; backs up `opencode.json`; skips services without a token; never prints a token value; does NOT
  deploy). Rejected: a deploy script (host-specific, needs tokens/root; the prompt already covers it).
- **Tests/conventions:** site configurator extended to ten services + all-in-one prompt/script blocks; baked
  prompt drift assertions for `prompt-all` and the installer line; `tests/install-all.test.js` runs the shell
  script against a temp HOME and `file://` fixture (wiring, idempotence, missing tokens, env tokens, IPv6
  bracketing, bad args, invalid JSON, token non-disclosure); `ALL-IN-ONE.md` prompt drift test. CI `site` job
  runs both test files.

**Deployed 2026-12-31 (server, 192.0.2.10):** all four containers + their sidecars up and healthy
(`agent-infra-seer-dockerproxy` GET-only; `agent-infra-runner-dockerproxy` CONTAINERS=1 POST=1;
`RUNNER_IMAGES=debian:bookworm-slim,alpine:latest,python:3.13-alpine` pre-pulled); tokens in host `.env` +
`agent-infra-tokens/<name>_token`; keyward recreated with nine backends; atlas entries registered; loopback
relay extended to 18795–18798; Mac `opencode.json` has four more `mcp.servers` + four instruction files;
environment snapshot updated. Live verification per service (healthz 200, bare `/mcp` 401, tools/list, one
real call each). Two runner bugs found and fixed during live verification (see the runner repo's decision
log: `LogConfig: none` blocks `/logs`; chunked responses were not decoded).

**visor ntfy (same day):** `NTFY_URL` + `NTFY_TOPIC` are set in the host `.env` — an anonymous ntfy
 topic (URL + topic recorded only there, never in this public repo); verified: a test approval reached ntfy
 and `notified` flipped to true, with `detail` excluded from the message.

**Follow-ups:** add the four to NanoClaw via the shared stdio bridge (`ncl groups config add-mcp-server`;
not done — no restart needed for OpenCode until its next service start); the server's own `opencode.json`
has no `mcp.servers` entries (left untouched).

## 2027-01-02 — hero layout pass + second configurator in the all-in-one section

**Context:** the hero had an eyebrow label above the `h1` and a two-column copy/figure grid, and the
"Make the samples yours" configurator existed only in section 01 (the suite) — a visitor who jumped
straight to section 02 (all-in-one) met prompts still hard-coded to the example address and OpenCode.

**Decision:**
- **Hero order:** full-width banner first, then `h1` → description → buttons → meta links → facts. The
  `eyebrow` label and its CSS are gone; the hero is a single-column grid (`"figure" "copy" "facts"`),
  and the hero `figcaption` is centred.
- **Second configurator:** the same block is repeated in `#all-in-one` under the section intro and above
  the copy/install blocks. Both blocks are discovered by `[data-configurator]` (per-block `data-config-*`
  hooks) and driven by one state in `site/app.js`, so editing either rewrites every endpoint, prompt,
  one-line installer and the other block. The copy uses `-aio` element ids and its radios are
  `name="agent-aio"` — a shared radio-group name would make arrow keys jump between the two sections.
  One `#live-status` region stays in section 01.
- **Widths:** no `max-width` caps on `.lede` or `.section-intro` (full box width); `.banner` loses its
  border and background.

**Rejected:** moving the configurator to section 02 only (visitors who read the cards first would lose
it); cloning the block with a copy of the state (two sources of truth); a shared radio-group name
(keyboard jumping).

**Note:** `docs/CONVENTIONS.md` §Website records the dual-block rule; `tests/site-app.test.js` asserts
the hero order, no eyebrow, unique ids, both configurators and both radio groups.
