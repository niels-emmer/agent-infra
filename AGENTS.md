# agent-infra — working contract

Umbrella repo for the `agent-infra` suite: the public website (`site/`), the shared Rust crate `agent-infra-kit` (`kit/`), shared conventions (`docs/CONVENTIONS.md`) and the build plan (`docs/PLAN.md`).

The ten services live in their own repos (`niels-emmer/agent-infra-{claimd,atlas,keyward,signalhub,blackbox,shelf,visor,seer,runner}` plus `agent-infra-browser-qa-mcp`) and depend on the kit by pinned git tag. An all-in-one installer (`scripts/install-all.sh`) and prompt (`ALL-IN-ONE.md`) wire the whole suite.

## Commands

```sh
cd kit
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
cargo build --release --locked
```

CI runs the same on push to `main` and PRs (`.github/workflows/ci.yml`). Pages deploys `site/` (`.github/workflows/pages.yml`).

Site checks (run in CI's `site` job):

```sh
node --check site/app.js
node --test tests/site-app.test.js tests/install-all.test.js
```

## Architecture map

- `kit/` — shared crate `agent-infra-kit`: token loading/compare (`token`), bearer + security-header/health helpers + graceful shutdown (`http`), MCP tool/result/args helpers (`mcp`, `args`), OpenAPI builder with `x-mcp-tools` (`openapi`), SQLite wrapper + migrations (`sqlite`), logging/healthcheck/env helpers (`cli`), optional MCP HTTP client behind feature `client` (`mcp_client`).
- `site/index.html`, `site/styles.css`, `site/app.js` — the single-page showcase (static, no build; one small first-party script). What/why/when card per project, a server-address + agent configurator (`app.js`, in both the services and all-in-one sections, one shared state) that rewrites endpoints and prompts (OpenCode, NanoClaw, Claude Code, generic AGENTS.md host) and the all-in-one prompt + installer line, a right-aligned Auto/Light/Dark theme switcher (`data-theme` + `localStorage`), baked default prompts for no-JS, an **All-in-one** section, moment → service table. Tests in `tests/site-app.test.js`. Dark CSS tokens live in two blocks (explicit `data-theme` and the Auto media query) — keep both in sync.
- `scripts/install-all.sh` — the one-line OpenCode client installer (idempotent; `mcp.servers.<name>` entries, `AGENT-USAGE.md` → `~/.config/opencode/instructions/agent-infra-<name>.md`, `instructions` array; backs up `opencode.json`; skips services without a token; never prints token values; does not deploy). Tested by `tests/install-all.test.js` against a temp HOME + `file://` raw fixture.
- `ALL-IN-ONE.md` — the all-in-one guide: the suite prompt (baked default equals `buildAllInOne()`), the one-liner, flags, verification, undo.
- `docs/PLAN.md` — the authoritative build plan and settled decisions.
- `docs/CONVENTIONS.md` — the uniform conventions every service follows.
- `docs/AGENT-USAGE.md` — the combined agent usage contract (when to call claimd, atlas, keyward, signalhub, blackbox, browser-qa-mcp, shelf, visor, seer, runner) and how the per-service rules are installed into any agent host; companion skill in `skills/agent-infra-services/SKILL.md`.
- `docs/decision-log.md` — decisions for this repo.

## Invariants / traps

- **Never change `notes/...` gbrain page links here** — not relevant. Keep this repo secret-free: no tokens, no `.env`, no personal data beyond public project text.
- Kit version bumps require a new `kit-vX.Y.Z` tag and a dependency bump in each service that needs it.
- Every service repo mirrors `CONVENTIONS.md`; update this repo and the convention copy together.
- **Agent usage contract stays in sync:** a service's MCP `instructions`, tool descriptions, `help` text and `AGENT-USAGE.md` must carry the same when-to-use triggers; `INSTALL.md`, the website prompts and this repo's `docs/CONVENTIONS.md` / `docs/AGENT-USAGE.md` change together when a trigger or tool changes.
- **All-in-one blocks stay in sync:** the `prompt-all` block and `install-all-script` line in `site/index.html` and the prompt in `ALL-IN-ONE.md` are generated from `buildAllInOne()` / `installAllScript()` in `site/app.js`; `tests/site-app.test.js` asserts all three. Per-service cards (`SERVICES` in `app.js`, 10 entries) must match the cards, nav and moment table in `index.html`.
- Pages workflow needs `actions: read` in permissions (deploy-pages lists the artifact through the Actions API — see doom4cyd's pages.yml comment).
- Website is static HTML/CSS with one small first-party `site/app.js` (no build, no external fonts/scripts/trackers). Baked default prompts in `site/index.html` must equal `buildPrompt()` in `site/app.js`; asset URLs are content-hashed (`styles.css?v=…`, `app.js?v=…`) — after editing either file recompute its 10-char SHA-256 and update the `?v=` value (`node --test tests/site-app.test.js` asserts both). Keep it accessible and honest.
- The kit's `MCP_TOKEN_FILE` must win over `MCP_TOKEN`; never log secret values or Authorization headers.
- Commit bodies for non-trivial changes carry `[ai]` + the lifecycle report. Repo-local git identity: `niels-emmer <80741632+niels-emmer@users.noreply.github.com>`.

## Pointers

- Plan: `docs/PLAN.md` · Conventions: `docs/CONVENTIONS.md` · Agent usage: `docs/AGENT-USAGE.md` · Decisions: `docs/decision-log.md`
- gbrain: `notes/agent-infra-plan`, `notes/agent-infra-build-log`, `notes/home-lan-services`
