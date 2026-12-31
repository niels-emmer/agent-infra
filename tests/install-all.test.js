"use strict";

/* Tests for scripts/install-all.sh — the one-line OpenCode client installer.
 * Runs the real bash script against a temp HOME with a file:// raw-URL fixture
 * (no network) and asserts on the resulting opencode.json and instruction files.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const SCRIPT = path.join(__dirname, "..", "scripts", "install-all.sh");

const SERVICES = [
  ["claimd", "8789", "CLAIMD_MCP_TOKEN"],
  ["atlas", "8790", "ATLAS_MCP_TOKEN"],
  ["keyward", "8791", "KEYWARD_MCP_TOKEN"],
  ["signalhub", "8792", "SIGNALHUB_MCP_TOKEN"],
  ["blackbox", "8793", "BLACKBOX_MCP_TOKEN"],
  ["browser-qa-mcp", "8794", "BROWSER_QA_MCP_TOKEN"],
  ["shelf", "8795", "SHELF_MCP_TOKEN"],
  ["visor", "8796", "VISOR_MCP_TOKEN"],
  ["seer", "8797", "SEER_MCP_TOKEN"],
  ["runner", "8798", "RUNNER_MCP_TOKEN"],
];

function envNameFor(name) {
  return SERVICES.find(([svc]) => svc === name)[2];
}

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agent-infra-install-all-"));
  const home = path.join(root, "home");
  const opencodeDir = path.join(home, ".config", "opencode");
  const instructionsDir = path.join(opencodeDir, "instructions");
  const raw = path.join(root, "raw");
  fs.mkdirSync(instructionsDir, { recursive: true });
  for (const [name] of SERVICES) {
    const dir = path.join(raw, "agent-infra-" + name, "main");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "AGENT-USAGE.md"),
      `<!-- agent-infra:${name}:start -->\n# ${name} test rules\n<!-- agent-infra:${name}:end -->\n`
    );
  }
  const env = { ...process.env, HOME: home };
  for (const [, , envName] of SERVICES) delete env[envName];
  return { root, home, opencodeDir, instructionsDir, raw, env };
}

function writeTokens(s, names) {
  const lines = names.map((name) => `${envNameFor(name)}=sekretof${name}0123456789abcdef`);
  fs.writeFileSync(path.join(s.opencodeDir, "agent-infra.env"), lines.join("\n") + "\n");
}

const BASE_CONFIG = {
  default_agent: "build",
  instructions: ["~/.config/opencode/instructions/base.md"],
  mcp: {
    timeout: 30000,
    servers: {
      gbrain: {
        type: "remote",
        url: "http://127.0.0.1:3131/mcp",
        headers: { Authorization: "Bearer {env:GBRAIN_REMOTE_TOKEN}" },
        disabled: false,
      },
    },
  },
  custom: { keep: true },
};

function writeConfig(s, cfg = BASE_CONFIG) {
  fs.writeFileSync(
    path.join(s.opencodeDir, "opencode.json"),
    JSON.stringify(cfg, null, 2) + "\n"
  );
}

function readConfig(s) {
  return JSON.parse(
    fs.readFileSync(path.join(s.opencodeDir, "opencode.json"), "utf8")
  );
}

function run(s, args, extraEnv = {}) {
  return spawnSync("bash", [SCRIPT, ...args], {
    env: { ...s.env, ...extraEnv },
    encoding: "utf8",
  });
}

function rawBase(s) {
  return "file://" + s.raw;
}

test("wires all ten services, downloads usage rules and backs up the config", () => {
  const s = setup();
  writeTokens(s, SERVICES.map(([name]) => name));
  writeConfig(s);

  const res = run(s, ["--host", "192.168.1.50", "--raw-base", rawBase(s)]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /wired 10 service/);

  const cfg = readConfig(s);
  for (const [name, port, envName] of SERVICES) {
    const entry = cfg.mcp.servers[name];
    assert.ok(entry, "missing server " + name);
    assert.equal(entry.type, "remote");
    assert.equal(entry.url, `http://192.168.1.50:${port}/mcp`);
    assert.equal(entry.headers.Authorization, "Bearer {env:" + envName + "}");
    assert.equal(entry.disabled, false);

    const inst = path.join(s.instructionsDir, "agent-infra-" + name + ".md");
    assert.ok(fs.existsSync(inst), "missing instruction file " + name);
    const text = fs.readFileSync(inst, "utf8");
    assert.match(text, new RegExp(`agent-infra:${name}:start`));
    assert.ok(
      cfg.instructions.includes(
        `~/.config/opencode/instructions/agent-infra-${name}.md`
      ),
      "instructions array missing " + name
    );
  }
  assert.equal(cfg.default_agent, "build");
  assert.equal(cfg.mcp.timeout, 30000);
  assert.ok(cfg.mcp.servers.gbrain, "existing server preserved");
  assert.deepEqual(cfg.custom, { keep: true });
  assert.equal(cfg.instructions.length, 11);
  assert.equal(cfg.instructions[0], "~/.config/opencode/instructions/base.md");

  const backups = fs
    .readdirSync(s.opencodeDir)
    .filter((f) => /^opencode\.json\.bak-\d{14}$/.test(f));
  assert.equal(backups.length, 1, "one backup created");

  // Token values must never be echoed.
  assert.ok(!res.stdout.includes("sekretof"));
  assert.ok(!res.stderr.includes("sekretof"));
});

test("is idempotent: a second run changes nothing and adds no duplicates", () => {
  const s = setup();
  writeTokens(s, SERVICES.map(([name]) => name));
  writeConfig(s);
  const first = run(s, ["--host", "192.168.1.50", "--raw-base", rawBase(s)]);
  assert.equal(first.status, 0, first.stderr);
  const afterFirst = readConfig(s);

  const second = run(s, ["--host", "192.168.1.50", "--raw-base", rawBase(s)]);
  assert.equal(second.status, 0, second.stderr);
  const afterSecond = readConfig(s);

  assert.deepEqual(afterSecond, afterFirst);
  assert.equal(afterSecond.instructions.length, 11);
});

test("skips services without a token and wires the rest", () => {
  const s = setup();
  writeTokens(s, ["claimd", "shelf"]);
  writeConfig(s);

  const res = run(s, ["--host", "192.168.1.50", "--raw-base", rawBase(s)]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /wired 2 service/);
  assert.match(res.stdout, /skip\s+atlas/);
  assert.match(res.stdout, /skipped \(missing token\):.*atlas/);

  const cfg = readConfig(s);
  assert.deepEqual(
    Object.keys(cfg.mcp.servers).sort(),
    ["claimd", "gbrain", "shelf"]
  );
  assert.equal(cfg.instructions.length, 3);
  assert.ok(!fs.existsSync(path.join(s.instructionsDir, "agent-infra-seer.md")));
});

test("exits 1 when no token is found and leaves the config untouched", () => {
  const s = setup();
  writeConfig(s);
  const before = fs.readFileSync(path.join(s.opencodeDir, "opencode.json"), "utf8");

  const res = run(s, ["--host", "192.168.1.50", "--raw-base", rawBase(s)]);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /no services wired/);
  assert.equal(
    fs.readFileSync(path.join(s.opencodeDir, "opencode.json"), "utf8"),
    before
  );
  assert.equal(
    fs.readdirSync(s.opencodeDir).filter((f) => f.includes(".bak-")).length,
    0
  );
});

test("reads tokens from the environment too (and never prints them)", () => {
  const s = setup();
  writeConfig(s);
  const res = run(
    s,
    ["--host", "192.168.1.50", "--services", "shelf", "--raw-base", rawBase(s)],
    { SHELF_MCP_TOKEN: "env-only-token-value-0123456789" }
  );
  assert.equal(res.status, 0, res.stderr);
  const cfg = readConfig(s);
  assert.ok(cfg.mcp.servers.shelf);
  assert.ok(!res.stdout.includes("env-only-token-value"));
  assert.ok(!res.stderr.includes("env-only-token-value"));
});

test("--services and --skip-instructions narrow the change", () => {
  const s = setup();
  writeTokens(s, SERVICES.map(([name]) => name));
  writeConfig(s);

  const res = run(s, [
    "--host",
    "192.168.1.50",
    "--services",
    "shelf,seer",
    "--skip-instructions",
    "--raw-base",
    rawBase(s),
  ]);
  assert.equal(res.status, 0, res.stderr);
  const cfg = readConfig(s);
  assert.deepEqual(
    Object.keys(cfg.mcp.servers).sort(),
    ["gbrain", "seer", "shelf"]
  );
  assert.deepEqual(cfg.instructions, [
    "~/.config/opencode/instructions/base.md",
  ]);
  assert.ok(!fs.existsSync(path.join(s.instructionsDir, "agent-infra-shelf.md")));
});

test("brackets IPv6 hosts in server URLs", () => {
  const s = setup();
  writeTokens(s, ["claimd"]);
  writeConfig(s);
  const res = run(s, [
    "--host",
    "http://[fd00::1]/",
    "--services",
    "claimd",
    "--skip-instructions",
    "--raw-base",
    rawBase(s),
  ]);
  assert.equal(res.status, 0, res.stderr);
  const cfg = readConfig(s);
  assert.equal(cfg.mcp.servers.claimd.url, "http://[fd00::1]:8789/mcp");
});

test("rejects bad arguments and bad config without leaving changes", () => {
  const s = setup();
  writeTokens(s, ["claimd"]);
  writeConfig(s);

  assert.equal(run(s, ["--raw-base", rawBase(s)]).status, 2, "missing host");
  assert.equal(
    run(s, ["--host", "192.168.1.50:1234", "--raw-base", rawBase(s)]).status,
    2,
    "host with port"
  );
  assert.equal(
    run(s, ["--host", "192.168.1.50/path"]).status,
    2,
    "host with path"
  );
  assert.equal(run(s, ["--host", "ok", "--nope"]).status, 2, "unknown flag");

  const help = run(s, ["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--host <host>/);

  // Invalid JSON config: exit 1, file untouched.
  fs.writeFileSync(path.join(s.opencodeDir, "opencode.json"), "{ not json");
  const bad = run(s, ["--host", "192.168.1.50", "--raw-base", rawBase(s)]);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /not valid JSON/);
  assert.equal(
    fs.readFileSync(path.join(s.opencodeDir, "opencode.json"), "utf8"),
    "{ not json"
  );
});
