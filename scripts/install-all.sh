#!/usr/bin/env bash
# agent-infra — all-in-one client installer for OpenCode.
#
# Wires the ten agent-infra MCP services into an OpenCode client:
#   - adds mcp.servers.<name> entries (remote, Bearer {env:<NAME>_MCP_TOKEN})
#   - downloads each service's AGENT-USAGE.md to
#     ~/.config/opencode/instructions/agent-infra-<name>.md
#   - adds those paths to the `instructions` array (always-on usage rules)
#
# Idempotent. Backs up opencode.json before writing. Never prints token values.
# It does NOT deploy anything: the services must already be running and their
# tokens present in the env or in the tokens file.
#
# Usage (one line):
#   curl -fsSL https://raw.githubusercontent.com/niels-emmer/agent-infra/main/scripts/install-all.sh \
#     | bash -s -- --host 192.0.2.10
#
# Prefer to hand the whole job (deploy + wire) to your agent? Use the all-in-one
# prompt in ALL-IN-ONE.md instead.
set -euo pipefail

SERVICES_ALL="claimd atlas keyward signalhub blackbox browser-qa-mcp shelf visor seer runner"
RAW_BASE_DEFAULT="https://raw.githubusercontent.com/niels-emmer/agent-infra"

HOST="${AGENT_INFRA_HOST:-}"
SERVICES="$SERVICES_ALL"
TOKENS_FILE="$HOME/.config/opencode/agent-infra.env"
CONFIG="$HOME/.config/opencode/opencode.json"
INSTRUCTIONS_DIR="$HOME/.config/opencode/instructions"
RAW_BASE="$RAW_BASE_DEFAULT"
SKIP_INSTRUCTIONS=0

usage() {
  cat <<'EOF'
agent-infra — all-in-one client installer for OpenCode

Wires every agent-infra MCP service into ~/.config/opencode/opencode.json:
adds mcp.servers.<name> (remote, Bearer {env:<NAME>_MCP_TOKEN}), downloads each
service's AGENT-USAGE.md into ~/.config/opencode/instructions/ and adds those
paths to the `instructions` array. Idempotent; backs up opencode.json first;
never prints a token value. Does not deploy anything.

Usage:
  install-all.sh --host <host> [options]

Options:
  --host <host>            Server LAN address or hostname (or AGENT_INFRA_HOST).
                           No scheme, port or path; IPv6 allowed bare or bracketed.
  --services <a,b,c>       Comma-separated subset (default: all ten).
  --tokens-file <path>     Token file to read <NAME>_MCP_TOKEN from
                           (default: ~/.config/opencode/agent-infra.env).
  --config <path>          opencode.json to update
                           (default: ~/.config/opencode/opencode.json).
  --instructions-dir <p>   Where to write agent-infra-<name>.md
                           (default: ~/.config/opencode/instructions).
  --raw-base <url>         Base URL for AGENT-USAGE.md fetching; accepts file://
                           (default: https://raw.githubusercontent.com/niels-emmer/agent-infra).
  --skip-instructions      Do not download AGENT-USAGE.md or touch `instructions`.
  -h, --help               Show this help.

Exit codes: 0 = at least one service wired; 1 = none wired (missing tokens) or
bad opencode.json; 2 = bad arguments.
EOF
}

svc_port() {
  case "$1" in
    claimd) echo 8789 ;;
    atlas) echo 8790 ;;
    keyward) echo 8791 ;;
    signalhub) echo 8792 ;;
    blackbox) echo 8793 ;;
    browser-qa-mcp) echo 8794 ;;
    shelf) echo 8795 ;;
    visor) echo 8796 ;;
    seer) echo 8797 ;;
    runner) echo 8798 ;;
    *) return 1 ;;
  esac
}

svc_env() {
  # Service name (minus a trailing -mcp) uppercased with - -> _ , then _MCP_TOKEN:
  #   shelf -> SHELF_MCP_TOKEN, browser-qa-mcp -> BROWSER_QA_MCP_TOKEN.
  local base
  base="$(printf '%s' "$1" | sed 's/-mcp$//' | tr '[:lower:]-' '[:upper:]_')"
  printf '%s_MCP_TOKEN' "$base"
}

die() {
  echo "install-all: $*" >&2
  exit "${2:-2}"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --host) HOST="${2:-}"; shift 2 ;;
    --host=*) HOST="${1#*=}"; shift ;;
    --services) SERVICES="${2:-}"; shift 2 ;;
    --services=*) SERVICES="${1#*=}"; shift ;;
    --tokens-file) TOKENS_FILE="${2:-}"; shift 2 ;;
    --tokens-file=*) TOKENS_FILE="${1#*=}"; shift ;;
    --config) CONFIG="${2:-}"; shift 2 ;;
    --config=*) CONFIG="${1#*=}"; shift ;;
    --instructions-dir) INSTRUCTIONS_DIR="${2:-}"; shift 2 ;;
    --instructions-dir=*) INSTRUCTIONS_DIR="${1#*=}"; shift ;;
    --raw-base) RAW_BASE="${2:-}"; shift 2 ;;
    --raw-base=*) RAW_BASE="${1#*=}"; shift ;;
    --skip-instructions) SKIP_INSTRUCTIONS=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "install-all: unknown argument: $1 (try --help)" >&2; exit 2 ;;
  esac
done

# --- validate host ------------------------------------------------------------
HOST="$(printf '%s' "$HOST" | sed -e 's#^https\{0,1\}://##' -e 's#/*$##' -e 's/^\[//' -e 's/\]$//')"
if [ -z "$HOST" ]; then
  echo "install-all: --host is required (or set AGENT_INFRA_HOST); see --help" >&2
  exit 2
fi
case "$HOST" in
  -*) echo "install-all: invalid host: $HOST" >&2; exit 2 ;;
  *[!A-Za-z0-9._:-]*) echo "install-all: invalid host: $HOST (address or hostname only, no port or path)" >&2; exit 2 ;;
  *:*:* ) ;; # two or more colons: IPv6, fine
  *:* ) echo "install-all: invalid host: $HOST (no port — each service has its own)" >&2; exit 2 ;;
esac

RAW_BASE="${RAW_BASE%/}"

# --- tools --------------------------------------------------------------------
command -v node >/dev/null 2>&1 || die "node is required to edit opencode.json"
if [ "$SKIP_INSTRUCTIONS" -eq 0 ]; then
  command -v curl >/dev/null 2>&1 || die "curl is required to fetch AGENT-USAGE.md (or pass --skip-instructions)"
fi

# --- token lookup (never prints the value) ------------------------------------
token_present() {
  local name="$1"
  local value
  value="$(printenv "$name" 2>/dev/null || true)"
  if [ -n "$value" ]; then
    return 0
  fi
  if [ -f "$TOKENS_FILE" ] && grep -Eq "^${name}=.+" "$TOKENS_FILE" 2>/dev/null; then
    return 0
  fi
  return 1
}

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/agent-infra-install-all.XXXXXX")"
trap 'rm -rf "$TMP_DIR"' EXIT
PAYLOAD="$TMP_DIR/payload.tsv"
: > "$PAYLOAD"

WIRED=0
SKIPPED=""

ASKED_LIST="$(printf '%s' "$SERVICES" | tr ',' ' ')"
for raw in $ASKED_LIST; do
  name="$raw"
  [ -z "$name" ] && continue
  if ! port="$(svc_port "$name")"; then
    echo "install-all: unknown service: $name (skipping)" >&2
    continue
  fi
  env_name="$(svc_env "$name")"
  if ! token_present "$env_name"; then
    SKIPPED="$SKIPPED $name"
    echo "  skip  $name — no $env_name in the environment or $TOKENS_FILE"
    continue
  fi
  inst_abs=""
  inst_display=""
  if [ "$SKIP_INSTRUCTIONS" -eq 0 ]; then
    mkdir -p "$INSTRUCTIONS_DIR"
    target="$INSTRUCTIONS_DIR/agent-infra-$name.md"
    url="$RAW_BASE/agent-infra-$name/main/AGENT-USAGE.md"
    if curl -fsSL "$url" -o "$target.tmp" 2>/dev/null; then
      mv "$target.tmp" "$target"
      inst_abs="$target"
      case "$target" in
        "$HOME"/*) inst_display="~/${target#"$HOME"/}" ;;
        *) inst_display="$target" ;;
      esac
    else
      rm -f "$target.tmp"
      echo "  note  $name — could not fetch $url (usage rules not updated)" >&2
    fi
  fi
  printf '%s\t%s\t%s\t%s\t%s\n' "$name" "$port" "$env_name" "$inst_abs" "$inst_display" >> "$PAYLOAD"
  WIRED=$((WIRED + 1))
done

if [ "$WIRED" -eq 0 ]; then
  echo "install-all: no services wired — no tokens found in the environment or in $TOKENS_FILE." >&2
  echo "install-all: add <NAME>_MCP_TOKEN=… lines there (mode 600) and rerun." >&2
  exit 1
fi

# --- merge into opencode.json (node, 2-space JSON, backup first) --------------
CONFIG_PATH="$CONFIG" HOST_VAL="$HOST" PAYLOAD_FILE="$PAYLOAD" node - <<'NODE'
const fs = require("fs");
const path = require("path");

const cfgPath = process.env.CONFIG_PATH;
const hostRaw = process.env.HOST_VAL;
const host = hostRaw.includes(":") ? "[" + hostRaw + "]" : hostRaw; // IPv6 in URLs
const rows = fs
  .readFileSync(process.env.PAYLOAD_FILE, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => {
    const [name, port, envName, instAbs, instDisplay] = line.split("\t");
    return { name, port, envName, instAbs: instAbs || "", instDisplay: instDisplay || "" };
  });

let cfg = {};
if (fs.existsSync(cfgPath)) {
  const raw = fs.readFileSync(cfgPath, "utf8");
  try {
    cfg = JSON.parse(raw);
  } catch (err) {
    console.error("install-all: " + cfgPath + " is not valid JSON: " + err.message);
    process.exit(1);
  }
  if (cfg === null || typeof cfg !== "object" || Array.isArray(cfg)) {
    console.error("install-all: " + cfgPath + " must contain a JSON object");
    process.exit(1);
  }
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const backup = cfgPath + ".bak-" + stamp;
  fs.copyFileSync(cfgPath, backup);
  console.error("install-all: backed up " + cfgPath + " -> " + backup);
} else {
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
}

if (!cfg.mcp || typeof cfg.mcp !== "object" || Array.isArray(cfg.mcp)) cfg.mcp = {};
if (!cfg.mcp.servers || typeof cfg.mcp.servers !== "object" || Array.isArray(cfg.mcp.servers)) {
  cfg.mcp.servers = {};
}
if (!Array.isArray(cfg.instructions)) cfg.instructions = [];

for (const row of rows) {
  cfg.mcp.servers[row.name] = {
    type: "remote",
    url: "http://" + host + ":" + row.port + "/mcp",
    headers: { Authorization: "Bearer {env:" + row.envName + "}" },
    disabled: false,
  };
  if (row.instDisplay) {
    const suffix = "/agent-infra-" + row.name + ".md";
    const idx = cfg.instructions.findIndex(
      (value) => typeof value === "string" && value.endsWith(suffix)
    );
    if (idx === -1) cfg.instructions.push(row.instDisplay);
    else cfg.instructions[idx] = row.instDisplay;
  }
}

fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n");

for (const row of rows) {
  const rules = row.instDisplay ? "  + usage rules" : "";
  console.log(
    "  wired " + row.name.padEnd(15) + "http://" + host + ":" + row.port + "/mcp" + rules
  );
}
NODE

echo "install-all: wired $WIRED service(s) into $CONFIG."
if [ -n "$SKIPPED" ]; then
  echo "install-all: skipped (missing token):$SKIPPED — add them to $TOKENS_FILE and rerun."
fi
echo "install-all: restart the OpenCode service from a fresh shell to pick up the changes."
