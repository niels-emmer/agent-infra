# Security

## Reporting

Please report suspected vulnerabilities privately via GitHub's "Report a vulnerability" (Security → Advisories) on the relevant repository instead of opening a public issue.

## Scope

`agent-infra` contains the `agent-infra-kit` library and the suite website. Each service has its own `SECURITY.md` and `docs/threat-models/`.

All services are **LAN-only** and bearer-token protected. They are not intended for exposure to the public internet. Tokens must never be committed; `.env` files are gitignored.
