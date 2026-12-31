# Changelog

## [0.2.0] — 2026-12-31

- Four new suite members: **shelf** (8795, content-addressed blob store), **visor** (8796, durable
  approval broker), **seer** (8797, read-only container log query), **runner** (8798, clean-image
  sandbox executor) — same contract, golden file set, kit `kit-v0.1.2`.
- README + website: ten service cards (what / why / when), configurator and moment table extended,
  and a new **All-in-one** section: the suite prompt (deploy + register + integrate, per agent) and
  the one-line OpenCode client installer.
- `scripts/install-all.sh` — idempotent client wiring (`mcp.servers.<name>`, usage-rule files,
  `instructions` array; backups; no tokens printed; no deploy) with `tests/install-all.test.js`.
- `ALL-IN-ONE.md`, CONVENTIONS (identity table, documented deviations), PLAN amendment,
  decision log, AGENT-USAGE and skill extended to ten services.

## [0.1.0] — 2026-12-26

- Suite bootstrap: conventions, shared `agent-infra-kit` crate (v0.1.0), decision log, build plan.
- Static GitHub Pages site.
