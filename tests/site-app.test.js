"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const {
  AGENTS,
  DEFAULT_HOST,
  SERVICES,
  TEMPLATE_SPEC,
  buildAllInOne,
  buildPrompt,
  installAllScript,
  normalizeHost,
  normalizeTheme,
} = require("../site/app.js");

const SITE_DIR = path.join(__dirname, "..", "site");
const indexHtml = fs.readFileSync(path.join(SITE_DIR, "index.html"), "utf8");
const stylesCss = fs.readFileSync(path.join(SITE_DIR, "styles.css"), "utf8");

function decodeText(html) {
  return html
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function promptBlocks() {
  const blocks = {};
  const re = /<code\b[^>]*\bdata-prompt="([^"]+)"[^>]*>([\s\S]*?)<\/code>/g;
  let match;
  while ((match = re.exec(indexHtml))) {
    blocks[match[1]] = decodeText(match[2]);
  }
  return blocks;
}

test("normalizeHost accepts addresses and rejects junk", () => {
  const empty = normalizeHost("");
  assert.equal(empty.ok, true);
  assert.equal(empty.display, DEFAULT_HOST);
  assert.equal(empty.isDefault, true);

  const ipv4 = normalizeHost("  192.168.1.20  ");
  assert.equal(ipv4.ok, true);
  assert.equal(ipv4.host, "192.168.1.20");
  assert.equal(ipv4.isDefault, false);

  const host = normalizeHost("http://Homeserver.LAN/");
  assert.equal(host.ok, true);
  assert.equal(host.host, "homeserver.lan");
  assert.equal(host.display, "homeserver.lan");

  const ipv6 = normalizeHost("fd00::1");
  assert.equal(ipv6.ok, true);
  assert.equal(ipv6.host, "fd00::1");
  assert.equal(ipv6.display, "[fd00::1]");

  assert.equal(normalizeHost("[fd00::1]").display, "[fd00::1]");

  for (const bad of [
    "192.168.1.20:8789",
    "192.168.1.20/path",
    "192.168.1",
    "999.1.1.1",
    "01.2.3.4",
    "a b",
    "user@host",
    "http://",
    "<script>alert(1)</script>",
    "a..b",
    "-leading.example",
    "x".repeat(254),
  ]) {
    assert.equal(normalizeHost(bad).ok, false, `expected reject: ${bad}`);
  }
});

test("normalizeTheme accepts only auto, light and dark", () => {
  assert.equal(normalizeTheme("light"), "light");
  assert.equal(normalizeTheme("dark"), "dark");
  assert.equal(normalizeTheme("auto"), "auto");
  assert.equal(normalizeTheme(null), "auto");
  assert.equal(normalizeTheme(undefined), "auto");
  assert.equal(normalizeTheme("solarized"), "auto");
});

test("buildPrompt generates the OpenCode default prompt", () => {
  const prompt = buildPrompt(SERVICES.claimd, "opencode", "10.0.0.5", true);
  assert.match(prompt, /^Install the agent-infra claimd MCP server for me and connect it to my OpenCode agent\./);
  assert.match(prompt, /Server: http:\/\/10\.0\.0\.5:8789\/mcp  \(MCP Streamable HTTP\)/);
  assert.match(prompt, /Auth:   Authorization: Bearer \$CLAIMD_MCP_TOKEN/);
  assert.match(prompt, /agent-infra-claimd\/main\/INSTALL\.md/);
  assert.match(prompt, /agent-infra-claimd\/main\/docs\/DEPLOYMENT\.md/);
  assert.match(prompt, /Deploy it on my server at 10\.0\.0\.5 if it is not already running there/);
  assert.match(prompt, /mcp\.servers\.claimd \(type remote\)/);
  assert.match(prompt, /~\/\.config\/opencode\/instructions\/agent-infra-claimd\.md/);
  assert.match(prompt, /`instructions` array in `~\/\.config\/opencode\/opencode\.json`/);
  assert.doesNotMatch(prompt, /undefined|<name>|<\/|agent-infra-mcp-stdio/);
});

test("each agent gets its own connect + always-on rules", () => {
  const host = "10.0.0.5";
  const url = "http://10.0.0.5:8789/mcp";

  const nanoclaw = buildPrompt(SERVICES.claimd, "nanoclaw", host, true);
  assert.match(nanoclaw, /agent-infra-mcp-stdio\.mjs/);
  assert.match(nanoclaw, /AGENT_INFRA_MCP_NAME=claimd/);
  assert.match(nanoclaw, new RegExp(`AGENT_INFRA_MCP_URL=${url.replace(/\./g, "\\.")}`));
  assert.match(nanoclaw, /NO_PROXY=10\.0\.0\.5/);
  assert.match(nanoclaw, /ncl groups config add-mcp-server --id <group-id> --name claimd/);
  assert.match(nanoclaw, /group's CLAUDE\.md/);
  assert.doesNotMatch(nanoclaw, /mcp\.servers\.claimd/);

  const claude = buildPrompt(SERVICES.claimd, "claude", host, true);
  assert.match(claude, /claude mcp add --transport http --scope user claimd \\\n    http:\/\/10\.0\.0\.5:8789\/mcp --header "Authorization: Bearer \$CLAIMD_MCP_TOKEN"/);
  assert.match(claude, /~\/\.claude\/CLAUDE\.md/);
  assert.match(claude, /agent-infra:claimd:start/);

  const generic = buildPrompt(SERVICES.claimd, "generic", host, true);
  assert.match(generic, /host's own MCP configuration format/);
  assert.match(generic, /global AGENTS\.md/);
  assert.match(generic, /agent-infra:claimd:start/);
});

test("every service and agent combination renders cleanly", () => {
  for (const [id, spec] of Object.entries(SERVICES)) {
    for (const agent of Object.keys(AGENTS)) {
      const prompt = buildPrompt(spec, agent, "10.0.0.5", true);
      assert.ok(prompt.includes(`http://10.0.0.5:${spec.port}/mcp`), `${id}/${agent} url`);
      assert.ok(prompt.includes(`Bearer $${spec.env}`), `${id}/${agent} env`);
      if (agent === "opencode") {
        assert.ok(prompt.includes(`agent-infra-${id}.md`), `${id}/${agent} instructions file`);
      } else {
        assert.ok(prompt.includes(`agent-infra:${id}:start`), `${id}/${agent} marker`);
      }
      assert.ok(prompt.includes(`agent-infra-${id}/main/INSTALL.md`), `${id}/${agent} read link`);
      assert.doesNotMatch(prompt, /undefined|\$\{/, `${id}/${agent} clean`);
    }
  }
});

test("generated prompts fit the desktop code block (no line wraps or scroll)", () => {
  const host = "192.168.1.50";
  const specs = Object.values(SERVICES).concat([TEMPLATE_SPEC]);
  for (const spec of specs) {
    for (const agent of Object.keys(AGENTS)) {
      const prompt = buildPrompt(spec, agent, host, true);
      for (const line of prompt.split("\n")) {
        assert.ok(
          line.length <= 105,
          `${spec.service}/${agent}: line is ${line.length} chars: ${line}`
        );
      }
    }
  }
  for (const agent of Object.keys(AGENTS)) {
    const prompt = buildAllInOne(agent, host);
    for (const line of prompt.split("\n")) {
      assert.ok(
        line.length <= 105,
        `all-in-one/${agent}: line is ${line.length} chars: ${line}`
      );
    }
    for (const line of installAllScript(host).split("\n")) {
      assert.ok(
        line.length <= 105,
        `install-all-script/${agent}: line is ${line.length} chars: ${line}`
      );
    }
  }
});

test("the all-in-one prompt covers every service and each agent's connect steps", () => {
  const host = "192.168.1.50";
  for (const [id, spec] of Object.entries(SERVICES)) {
    const opencode = buildAllInOne("opencode", host);
    assert.ok(opencode.includes(`${id} ${spec.port}`), `all-in-one lists ${id}`);
    assert.ok(opencode.includes("ALL-IN-ONE.md"));
    assert.ok(opencode.includes("docs/AGENT-USAGE.md"));
    assert.ok(opencode.includes("$<NAME>_MCP_TOKEN"));
    assert.ok(opencode.includes("mcp.servers.<name>"));
    assert.ok(opencode.includes("~/.config/opencode/agent-infra.env"));
    assert.doesNotMatch(opencode, /undefined|\$\{|<port>\/mcp/);
  }
  const hostLine = buildAllInOne("opencode", host);
  assert.match(hostLine, /Server: 192\.168\.1\.50 {2}\(ten MCP services, one port each\):/);

  const nanoclaw = buildAllInOne("nanoclaw", host);
  assert.match(nanoclaw, /agent-infra-mcp-stdio\.mjs/);
  assert.match(nanoclaw, /NO_PROXY=192\.168\.1\.50/);
  assert.match(nanoclaw, /group's CLAUDE\.md/);
  assert.doesNotMatch(nanoclaw, /mcp\.servers\.<name>/);

  const claude = buildAllInOne("claude", host);
  assert.match(claude, /claude mcp add --transport http --scope user <name> \\/);
  assert.match(claude, /http:\/\/192\.168\.1\.50:<port>\/mcp/);
  assert.match(claude, /~\/\.claude\/CLAUDE\.md/);

  const generic = buildAllInOne("generic", host);
  assert.match(generic, /global AGENTS\.md/);
  assert.match(generic, /agent-infra:<name>:start/);
});

test("ALL-IN-ONE.md carries the same default all-in-one prompt", () => {
  const doc = fs.readFileSync(path.join(__dirname, "..", "ALL-IN-ONE.md"), "utf8");
  assert.ok(
    doc.includes(buildAllInOne("opencode", DEFAULT_HOST)),
    "ALL-IN-ONE.md prompt drifted from buildAllInOne() — regenerate from site/app.js"
  );
  assert.ok(doc.includes("scripts/install-all.sh"));
});

test("installAllScript is a reproducible one-line-capable installer", () => {
  const script = installAllScript("192.168.1.50");
  assert.equal(
    script,
    "curl -fsSL https://raw.githubusercontent.com/niels-emmer/agent-infra/main/scripts/install-all.sh \\\n  | bash -s -- --host 192.168.1.50"
  );
  // IPv6 is passed bare to the installer (which brackets it in URLs itself).
  assert.match(installAllScript("[fd00::1]"), /--host fd00::1$/);
  assert.doesNotMatch(installAllScript("[fd00::1]"), /\[fd00::1\]/);
});

test("IPv6 hosts are bracketed in URLs and bare in NO_PROXY", () => {
  const display = normalizeHost("fd00::1").display;
  const opencode = buildPrompt(SERVICES.claimd, "opencode", display, true);
  assert.match(opencode, /Server: http:\/\/\[fd00::1\]:8789\/mcp/);
  const nanoclaw = buildPrompt(SERVICES.claimd, "nanoclaw", display, true);
  assert.match(nanoclaw, /NO_PROXY=fd00::1;/);
});

test("the template prompt keeps its placeholders", () => {
  const prompt = buildPrompt(TEMPLATE_SPEC, "opencode", DEFAULT_HOST, true);
  assert.match(prompt, /Install the agent-infra <name> MCP server/);
  assert.match(prompt, /agent-infra-<name>\/main\/INSTALL\.md/);
  assert.match(prompt, /Server: http:\/\/192\.0\.2\.10:<port>\/mcp/);
  assert.match(prompt, /Bearer \$<NAME>_MCP_TOKEN/);
  assert.match(prompt, /mcp\.servers\.<name>/);
  assert.match(prompt, /agent-infra-<name>\.md/);
  assert.doesNotMatch(prompt, /undefined|\$\{/);
});

test("baked default prompts in index.html match buildPrompt()", () => {
  const blocks = promptBlocks();
  for (const [id, spec] of Object.entries(SERVICES)) {
    assert.ok(blocks[id], `missing baked prompt for ${id}`);
    assert.equal(
      blocks[id],
      buildPrompt(spec, "opencode", DEFAULT_HOST, true),
      `baked prompt drift for ${id} — regenerate from site/app.js`
    );
  }
  assert.ok(blocks.template, "missing baked template prompt");
  assert.equal(
    blocks.template,
    buildPrompt(TEMPLATE_SPEC, "opencode", DEFAULT_HOST, true),
    "baked template prompt drift — regenerate from site/app.js"
  );
  assert.ok(blocks.all, "missing baked all-in-one prompt");
  assert.equal(
    blocks.all,
    buildAllInOne("opencode", DEFAULT_HOST),
    "baked all-in-one prompt drift — regenerate from site/app.js"
  );
  const scriptBlock = indexHtml.match(
    /<code id="install-all-script">([\s\S]*?)<\/code>/
  );
  assert.ok(scriptBlock, "missing baked install-all script");
  assert.equal(
    decodeText(scriptBlock[1]),
    installAllScript(DEFAULT_HOST),
    "baked install-all script drift — regenerate from site/app.js"
  );
});

test("the hero leads with the banner and both sections carry a configurator", () => {
  assert.doesNotMatch(indexHtml, /class="eyebrow"/);
  assert.doesNotMatch(stylesCss, /\.eyebrow\b/);
  assert.match(stylesCss, /grid-template-areas: "figure" "copy" "facts"/);

  const hero = indexHtml.slice(
    indexHtml.indexOf('<section class="hero"'),
    indexHtml.indexOf('<section id="projects"')
  );
  const order = [
    '<figure class="hero-figure">',
    '<div class="hero-copy">',
    'id="hero-title"',
    'class="lede"',
    'class="hero-actions"',
    'class="hero-facts"',
  ].map((needle) => hero.indexOf(needle));
  assert.ok(order.every((index) => index !== -1), "hero parts present");
  for (let i = 1; i < order.length; i += 1) {
    assert.ok(order[i - 1] < order[i], `hero order broken at ${i}`);
  }

  const ids = [...indexHtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  const dupes = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  assert.deepEqual(dupes, [], `duplicate ids: ${dupes.join(", ")}`);

  assert.equal((indexHtml.match(/data-configurator/g) || []).length, 2);
  assert.equal((indexHtml.match(/data-config-host/g) || []).length, 2);
  assert.equal((indexHtml.match(/data-config-error/g) || []).length, 2);
  assert.equal((indexHtml.match(/data-config-reset/g) || []).length, 2);
  assert.equal((indexHtml.match(/data-agent-choice/g) || []).length, 8);
  assert.equal((indexHtml.match(/\bname="agent"/g) || []).length, 4);
  assert.equal((indexHtml.match(/\bname="agent-aio"/g) || []).length, 4);
  assert.equal((indexHtml.match(/id="live-status"/g) || []).length, 1);

  // In the all-in-one section the configurator sits under the section intro
  // and above the copy/install blocks it rewrites.
  const aio = indexHtml.slice(indexHtml.indexOf('<section id="all-in-one">'));
  const intro = aio.indexOf('class="section-intro"');
  const config = aio.indexOf('id="setup-aio"');
  const grid = aio.indexOf('class="aio-grid"');
  assert.ok(intro !== -1 && config !== -1 && grid !== -1, "all-in-one structure present");
  assert.ok(intro < config && config < grid, "configurator sits between intro and prompts");
});

test("theme switcher exists with CSS light/dark overrides", () => {
  const choices = [...indexHtml.matchAll(/data-theme-choice="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(choices, ["auto", "light", "dark"]);
  assert.match(indexHtml, /class="theme-switch"[^>]*aria-label="Color theme"/);
  assert.match(indexHtml, /<noscript><style>[^<]*\.theme-switch[^<]*<\/style><\/noscript>/);
  assert.match(stylesCss, /:root\[data-theme="light"\]/);
  assert.match(stylesCss, /:root\[data-theme="dark"\]/);
  assert.match(stylesCss, /@media \(prefers-color-scheme: dark\)[\s\S]*:root:not\(\[data-theme="light"\]\)/);
});

test("asset URLs are cache-busted by their content hash", () => {
  const hash = (buf) => crypto.createHash("sha256").update(buf).digest("hex").slice(0, 10);
  const cssHash = hash(fs.readFileSync(path.join(SITE_DIR, "styles.css")));
  const jsHash = hash(fs.readFileSync(path.join(SITE_DIR, "app.js")));
  assert.ok(
    indexHtml.includes(`href="styles.css?v=${cssHash}"`),
    `styles.css?v= must match styles.css content (${cssHash}) — bump after editing styles.css`
  );
  assert.ok(
    indexHtml.includes(`src="app.js?v=${jsHash}"`),
    `app.js?v= must match app.js content (${jsHash}) — bump after editing app.js`
  );
});

test("index.html carries the configurator, cards and first-party assets only", () => {
  assert.match(indexHtml, /<script src="app\.js\?v=[0-9a-f]{10}"><\/script>/);
  assert.equal((indexHtml.match(/<script\b/g) || []).length, 1);
  assert.equal((indexHtml.match(/<link\b[^>]*rel="stylesheet"/g) || []).length, 1);
  assert.doesNotMatch(indexHtml, /<link\b[^>]*href="https?:/);
  assert.doesNotMatch(indexHtml, /<script\b[^>]*src="https?:/);

  assert.match(indexHtml, /id="server-host"/);
  assert.match(indexHtml, /id="host-error"/);
  assert.match(indexHtml, /id="setup"/);
  assert.match(indexHtml, /id="config-reset"/);
  assert.match(indexHtml, /data-copy="prompt-claimd"/);

  const radios = [...indexHtml.matchAll(/<input\b[^>]*type="radio"[^>]*name="agent"[^>]*value="([^"]+)"/g)]
    .map((m) => m[1]);
  assert.deepEqual(radios.sort(), Object.keys(AGENTS).sort());

  for (const id of Object.keys(SERVICES)) {
    assert.match(indexHtml, new RegExp(`id="${id}"`), `missing card ${id}`);
    assert.match(indexHtml, new RegExp(`href="#${id}"`), `missing index link ${id}`);
  }

  const articles = [...indexHtml.matchAll(/<article\b[^>]*>/g)].map((m) => m[0]);
  assert.equal(articles.length, Object.keys(SERVICES).length);
  for (const tag of articles) {
    const service = (tag.match(/data-service="([^"]+)"/) || [])[1];
    const port = (tag.match(/data-port="([^"]+)"/) || [])[1];
    const env = (tag.match(/data-env="([^"]+)"/) || [])[1];
    const spec = SERVICES[service];
    assert.ok(spec, `unknown service in card: ${service}`);
    assert.equal(port, spec.port);
    assert.equal(env, spec.env);
  }

  assert.equal((indexHtml.match(/<h4>What it does<\/h4>/g) || []).length, 10);
  assert.equal((indexHtml.match(/<h4>Why you&rsquo;d want it<\/h4>/g) || []).length, 10);
  assert.equal((indexHtml.match(/<h4>When your agent uses it<\/h4>/g) || []).length, 10);

  // All-in-one section with the prompt and the one-line installer.
  assert.match(indexHtml, /<section id="all-in-one">/);
  assert.match(indexHtml, /data-copy="prompt-all"/);
  assert.match(indexHtml, /data-copy="install-all-script"/);
  assert.match(indexHtml, /id="install-all-script"/);
});
