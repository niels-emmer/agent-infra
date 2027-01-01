/* agent-infra site — install configurator.
 * First-party, no dependencies, no network calls. Progressive enhancement:
 * the default OpenCode + 192.0.2.10 examples are baked into index.html, and
 * this file rewrites them as the visitor changes the server address or agent.
 */
(function () {
  "use strict";

  var DEFAULT_HOST = "192.0.2.10";
  var DEFAULT_AGENT = "opencode";
  var STORAGE_KEY = "agent-infra.site.config";
  var THEME_KEY = "agent-infra.site.theme";
  var SUITE_DOCS = "https://raw.githubusercontent.com/niels-emmer/agent-infra/main";

  var AGENTS = {
    opencode: {
      label: "OpenCode",
      hint: "Registers a remote MCP server as mcp.servers.<name> in ~/.config/opencode/opencode.json and adds the usage rules to the instructions array.",
    },
    nanoclaw: {
      label: "NanoClaw",
      hint: "Registers through the shared stdio bridge — plain type:http entries collide in the container's opencode — and puts the usage rules in the group's CLAUDE.md.",
    },
    claude: {
      label: "Claude Code",
      hint: "Adds a remote HTTP server with claude mcp add at user scope and appends the usage rules to your user-level CLAUDE.md.",
    },
    generic: {
      label: "AGENTS.md host",
      hint: "For an AGENTS.md host (Codex, Cursor, other): connect it with that host's own MCP configuration format and append the usage rules to your global AGENTS.md.",
    },
  };

  var SERVICES = {
    claimd: { service: "claimd", port: "8789", env: "CLAIMD_MCP_TOKEN" },
    atlas: { service: "atlas", port: "8790", env: "ATLAS_MCP_TOKEN" },
    keyward: { service: "keyward", port: "8791", env: "KEYWARD_MCP_TOKEN" },
    signalhub: { service: "signalhub", port: "8792", env: "SIGNALHUB_MCP_TOKEN" },
    blackbox: { service: "blackbox", port: "8793", env: "BLACKBOX_MCP_TOKEN" },
    "browser-qa-mcp": { service: "browser-qa-mcp", port: "8794", env: "BROWSER_QA_MCP_TOKEN" },
    shelf: { service: "shelf", port: "8795", env: "SHELF_MCP_TOKEN" },
    visor: { service: "visor", port: "8796", env: "VISOR_MCP_TOKEN" },
    seer: { service: "seer", port: "8797", env: "SEER_MCP_TOKEN" },
    runner: { service: "runner", port: "8798", env: "RUNNER_MCP_TOKEN" },
  };

  var TEMPLATE_SPEC = { service: "<name>", port: "<port>", env: "<NAME>_MCP_TOKEN" };

  var HOST_ERROR = "Enter a hostname or IP address only — no port, path or spaces.";

  function fail() {
    return { ok: false, error: HOST_ERROR };
  }

  /* Validate and normalise the server address.
   * Accepts IPv4, IPv6 (bracketed or bare) and hostnames. Strips a leading
   * scheme and trailing slashes, rejects ports, paths and credentials. */
  function normalizeHost(raw) {
    var value = typeof raw === "string" ? raw.trim() : "";
    if (value === "") {
      return { ok: true, host: DEFAULT_HOST, display: DEFAULT_HOST, isDefault: true };
    }
    value = value.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    if (value === "" || /[\s/@]/.test(value)) return fail();

    var v6 = null;
    if (value.charAt(0) === "[" && value.charAt(value.length - 1) === "]") {
      v6 = value.slice(1, -1);
    } else if (value.indexOf(":") !== -1) {
      v6 = value;
    }
    if (v6 !== null) {
      if (!/^[0-9a-fA-F:.]+$/.test(v6)) return fail();
      try {
        var parsed = new URL("http://[" + v6 + "]/");
        var norm = parsed.hostname.replace(/^\[|\]$/g, "");
        if (norm.indexOf(":") === -1) return fail();
        return { ok: true, host: norm, display: "[" + norm + "]", isDefault: false };
      } catch (err) {
        return fail();
      }
    }

    if (/^[0-9.]+$/.test(value)) {
      var parts = value.split(".");
      if (parts.length !== 4) return fail();
      for (var i = 0; i < parts.length; i += 1) {
        var p = parts[i];
        if (!/^(0|[1-9][0-9]{0,2})$/.test(p) || Number(p) > 255) return fail();
      }
      return { ok: true, host: value, display: value, isDefault: false };
    }

    if (value.length > 253) return fail();
    var labels = value.split(".");
    for (var j = 0; j < labels.length; j += 1) {
      if (!/^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(labels[j])) return fail();
    }
    var lower = value.toLowerCase();
    return { ok: true, host: lower, display: lower, isDefault: false };
  }

  /* Build the install prompt for one service (or the <name> template) and one
   * agent. host is the URL form (IPv6 already bracketed). deployFirst adds the
   * deploy step and docs/DEPLOYMENT.md to the reading list. */
  function buildPrompt(spec, agent, host, deployFirst) {
    var service = spec.service;
    var port = spec.port;
    var env = spec.env;
    var a = Object.prototype.hasOwnProperty.call(AGENTS, agent) ? agent : DEFAULT_AGENT;
    var hostRaw = host.replace(/^\[|\]$/g, "");
    var url = "http://" + host + ":" + port + "/mcp";
    var base = "https://raw.githubusercontent.com/niels-emmer/agent-infra-" + service + "/main";
    var to = a === "generic" ? "my coding agent" : "my " + AGENTS[a].label + " agent";
    var authSuffix =
      a === "opencode"
        ? "token in ~/.config/opencode/agent-infra.env"
        : "token from the server's .env";

    var lines = [
      "Install the agent-infra " + service + " MCP server for me and connect it to " + to + ".",
      "",
      "Read these first:",
      "- " + base + "/INSTALL.md",
      "- " + base + "/API.md",
      "- " + base + "/AGENT-USAGE.md",
    ];
    if (deployFirst) lines.push("- " + base + "/docs/DEPLOYMENT.md");
    lines.push(
      "",
      "Server: " + url + "  (MCP Streamable HTTP)",
      "Auth:   Authorization: Bearer $" + env + "   (" + authSuffix + ")",
      ""
    );
    if (deployFirst) {
      lines.push(
        "Deploy it on my server at " + host + " if it is not already running there",
        "(follow docs/DEPLOYMENT.md).",
        ""
      );
    }

    if (a === "opencode") {
      lines.push(
        "Add it to my OpenCode MCP config as mcp.servers." + service + " (type remote), then",
        "verify with initialize + tools/list and call the `help` tool. Then make the usage",
        "rules always-on: copy the block from AGENT-USAGE.md into my agent's global",
        "instructions. For OpenCode, write it to",
        "`~/.config/opencode/instructions/agent-infra-" + service + ".md` and add that path",
        "to the `instructions` array in `~/.config/opencode/opencode.json`. Confirm the",
        "instruction file is loaded and call `help`."
      );
    } else if (a === "nanoclaw") {
      lines.push(
        "Register it with my NanoClaw agent through the shared stdio bridge — not a plain",
        "type:http MCP entry, because the group container's opencode keys remote bearer",
        "headers per host. Use `agent-infra-mcp-stdio.mjs` with env",
        "AGENT_INFRA_MCP_NAME=" + service + ", AGENT_INFRA_MCP_URL=" + url + ",",
        "AGENT_INFRA_MCP_TOKEN, and NO_PROXY=" + hostRaw + "; add it with",
        "`ncl groups config add-mcp-server --id <group-id> --name " + service + "` and mirror",
        "the entry into the group's container.json (see",
        SUITE_DOCS + "/docs/CONVENTIONS.md).",
        "Put the token in the group folder's `" + service + ".token` (mode 600). Make the",
        "usage rules always-on: append the delimited block from AGENT-USAGE.md to the",
        "group's CLAUDE.md (or the global",
        "groups/CLAUDE.md), replacing any existing block between the",
        "`agent-infra:" + service + ":start` / `agent-infra:" + service + ":end` markers.",
        "Sync container.json, restart the group, verify with initialize + tools/list",
        "and call `help`."
      );
    } else if (a === "claude") {
      lines.push(
        "Store the token as $" + env + " in your environment (never commit it), then add it",
        "to Claude Code as a remote HTTP MCP server at user scope:",
        "  claude mcp add --transport http --scope user " + service + " \\",
        '    ' + url + ' --header "Authorization: Bearer $' + env + '"',
        "Make the usage rules always-on: append the delimited block from AGENT-USAGE.md to",
        "my user-level CLAUDE.md (~/.claude/CLAUDE.md), replacing any existing block",
        "between the `agent-infra:" + service + ":start` / `agent-infra:" + service + ":end`",
        "markers. Verify with `claude mcp list` (or `/mcp` inside Claude Code), then call `help`."
      );
    } else {
      lines.push(
        "Connect it to my agent as a remote HTTP MCP server (Streamable HTTP) using this",
        "host's own MCP configuration format, with header `Authorization: Bearer $" + env + "`.",
        "Make the usage rules always-on: append the delimited block from AGENT-USAGE.md to",
        "my global AGENTS.md, replacing any existing block between the",
        "`agent-infra:" + service + ":start` / `agent-infra:" + service + ":end` markers.",
        "Verify with initialize + tools/list and call `help`."
      );
    }
    return lines.join("\n");
  }

  /* Wrap a list of "name port" items into comma-separated lines of at most
   * `width` characters (the final line has no trailing comma). */
  function wrapServiceList(items, width) {
    var limit = width || 68;
    var lines = [];
    var current = "";
    for (var i = 0; i < items.length; i += 1) {
      var piece = items[i] + (i < items.length - 1 ? "," : "");
      if (current && current.length + 1 + piece.length > limit) {
        lines.push(current);
        current = piece;
      } else {
        current = current ? current + " " + piece : piece;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  /* Build the all-in-one install prompt: deploy, connect and integrate the
   * whole suite for one agent and host. */
  function buildAllInOne(agent, host) {
    var a = Object.prototype.hasOwnProperty.call(AGENTS, agent) ? agent : DEFAULT_AGENT;
    var hostDisplay = host;
    var hostRaw = host.replace(/^\[|\]$/g, "");
    var to = a === "generic" ? "my coding agent" : "my " + AGENTS[a].label + " agent";
    var serviceLines = wrapServiceList(
      Object.keys(SERVICES).map(function (name) {
        return name + " " + SERVICES[name].port;
      })
    );

    var lines = [
      "Install the whole agent-infra suite for me and connect it to " + to + ".",
      "",
      "Read these first:",
      "- " + SUITE_DOCS + "/ALL-IN-ONE.md",
      "- " + SUITE_DOCS + "/docs/CONVENTIONS.md",
      "- " + SUITE_DOCS + "/docs/AGENT-USAGE.md",
      "",
      "Server: " + hostDisplay + "  (ten MCP services, one port each):",
    ].concat(serviceLines);

    lines.push(
      "",
      "Each service is its own public repo niels-emmer/agent-infra-<name> with",
      "INSTALL.md, API.md, AGENT-USAGE.md and docs/DEPLOYMENT.md; raw files live at",
      "https://raw.githubusercontent.com/niels-emmer/agent-infra-<name>/main/.",
      "",
      "For every service, in this order:",
      "1. Read its INSTALL.md and docs/DEPLOYMENT.md. Deploy it on my server at " + hostDisplay,
      "   if it is not already running there.",
      "2. Generate its bearer token (openssl rand -hex 32); store it in the host .env",
      "   and as $<NAME>_MCP_TOKEN in the client's environment (OpenCode:",
      "   ~/.config/opencode/agent-infra.env, mode 600)."
    );

    if (a === "opencode") {
      lines.push(
        "3. Add it to my OpenCode MCP config as mcp.servers.<name> (type remote).",
        "4. Save its AGENT-USAGE.md block to",
        "   ~/.config/opencode/instructions/agent-infra-<name>.md and add that path to",
        "   the `instructions` array in ~/.config/opencode/opencode.json.",
        "5. Verify with initialize + tools/list and call the `help` tool."
      );
    } else if (a === "nanoclaw") {
      lines.push(
        "3. Register it with my NanoClaw bot via the shared stdio bridge",
        "   (agent-infra-mcp-stdio.mjs with AGENT_INFRA_MCP_NAME, AGENT_INFRA_MCP_URL,",
        "   AGENT_INFRA_MCP_TOKEN and NO_PROXY=" + hostRaw + ") — not a plain type:http",
        "   entry. Token in the group folder's <name>.token (mode 600).",
        "4. Append its AGENT-USAGE.md block (between agent-infra:<name>:start and",
        "   agent-infra:<name>:end) to the group's CLAUDE.md.",
        "5. Verify with initialize + tools/list and call the `help` tool."
      );
    } else if (a === "claude") {
      lines.push(
        "3. Add it to Claude Code at user scope:",
        "   claude mcp add --transport http --scope user <name> \\",
        "     http://" + hostDisplay + ":<port>/mcp --header \"Authorization: Bearer $<NAME>_MCP_TOKEN\"",
        "4. Append its AGENT-USAGE.md block (between agent-infra:<name>:start and",
        "   agent-infra:<name>:end) to ~/.claude/CLAUDE.md.",
        "5. Verify with `claude mcp list` (or /mcp inside Claude Code), then call `help`."
      );
    } else {
      lines.push(
        "3. Connect it to my agent as a remote HTTP MCP server (Streamable HTTP) using",
        "   that host's own MCP configuration format, with header",
        "   `Authorization: Bearer $<NAME>_MCP_TOKEN`.",
        "4. Append its AGENT-USAGE.md block (between agent-infra:<name>:start and",
        "   agent-infra:<name>:end) to my global AGENTS.md.",
        "5. Verify with initialize + tools/list and call the `help` tool."
      );
    }

    lines.push(
      "",
      "After all services:",
      "- Deploy nothing that is already healthy; reuse a service that is already running.",
      "- Register every service in atlas and keyward (see docs/AGENT-USAGE.md).",
      "- Keep the usage rules always-on — they are what makes the agent actually call",
      "  these services: connected is not used.",
      "- Report what is running, what is not, and anything you could not verify."
    );
    return lines.join("\n");
  }

  /* The one-line terminal installer (wires an existing suite into OpenCode). */
  function installAllScript(host) {
    var hostRaw = String(host).replace(/^\[|\]$/g, "");
    return (
      "curl -fsSL " + SUITE_DOCS + "/scripts/install-all.sh \\\n" +
      "  | bash -s -- --host " + hostRaw
    );
  }

  function normalizeTheme(value) {
    return value === "light" || value === "dark" ? value : "auto";
  }

  function readTheme() {
    try {
      return normalizeTheme(window.localStorage.getItem(THEME_KEY));
    } catch (err) {
      return "auto";
    }
  }

  function applyTheme(theme) {
    var t = normalizeTheme(theme);
    if (t === "auto") {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.setAttribute("data-theme", t);
    }
  }

  function initTheme(initial) {
    var buttons = Array.prototype.slice.call(
      document.querySelectorAll("[data-theme-choice]")
    );
    if (!buttons.length) return;
    var liveStatus = document.getElementById("live-status");
    var announceTimer = null;

    function mark(theme) {
      buttons.forEach(function (button) {
        button.setAttribute(
          "aria-pressed",
          button.dataset.themeChoice === theme ? "true" : "false"
        );
      });
    }

    function setTheme(theme, persist, announce) {
      var t = normalizeTheme(theme);
      applyTheme(t);
      mark(t);
      if (persist) {
        try {
          if (t === "auto") window.localStorage.removeItem(THEME_KEY);
          else window.localStorage.setItem(THEME_KEY, t);
        } catch (err) {
          /* ignore unavailable storage */
        }
      }
      if (announce && liveStatus) {
        liveStatus.textContent = "";
        clearTimeout(announceTimer);
        announceTimer = setTimeout(function () {
          liveStatus.textContent = "Theme: " + t;
        }, 40);
      }
    }

    buttons.forEach(function (button) {
      button.addEventListener("click", function () {
        setTheme(button.dataset.themeChoice, true, true);
      });
    });

    mark(normalizeTheme(initial));
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(
        function () { return true; },
        function () { return legacyCopy(text); }
      );
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "0";
    area.style.left = "-9999px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (err) {
      ok = false;
    }
    document.body.removeChild(area);
    return ok;
  }

  /* Every configurator block on the page (the services section and the
   * all-in-one section) shares one state and writes into the same samples. */
  function collectConfigurators() {
    var roots = Array.prototype.slice.call(
      document.querySelectorAll("[data-configurator]")
    );
    var parts = [];
    roots.forEach(function (root) {
      var hostInput = root.querySelector("[data-config-host]");
      var hostError = root.querySelector("[data-config-error]");
      if (!hostInput || !hostError) return;
      parts.push({
        hostInput: hostInput,
        hostError: hostError,
        agentHint: root.querySelector("[data-config-agent-hint]"),
        statusAgent: root.querySelector("[data-config-status-agent]"),
        statusHost: root.querySelector("[data-config-status-host]"),
        statusNote: root.querySelector("[data-config-status-note]"),
        resetButton: root.querySelector("[data-config-reset]"),
      });
    });
    return parts;
  }

  function init() {
    var configurators = collectConfigurators();
    if (!configurators.length) return;

    var radioInputs = Array.prototype.slice.call(
      document.querySelectorAll("[data-agent-choice]")
    );
    var liveStatus = document.getElementById("live-status");

    var state = {
      hostRaw: DEFAULT_HOST,
      hostDisplay: DEFAULT_HOST,
      hostIsDefault: true,
      agent: DEFAULT_AGENT,
      showError: false,
    };

    var announceTimer = null;
    function announce(message) {
      if (!liveStatus) return;
      liveStatus.textContent = "";
      clearTimeout(announceTimer);
      announceTimer = setTimeout(function () {
        liveStatus.textContent = message;
      }, 40);
    }

    function loadInitial() {
      var hostParam = null;
      var agentParam = null;
      try {
        var params = new URLSearchParams(window.location.search);
        hostParam = params.get("host");
        agentParam = params.get("agent");
      } catch (err) {
        hostParam = null;
        agentParam = null;
      }
      if (hostParam === null && agentParam === null) {
        try {
          var stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
          if (stored && typeof stored === "object") {
            if (typeof stored.host === "string") hostParam = stored.host;
            if (typeof stored.agent === "string") agentParam = stored.agent;
          }
        } catch (err) {
          /* ignore unavailable storage */
        }
      }
      if (agentParam && Object.prototype.hasOwnProperty.call(AGENTS, agentParam)) {
        state.agent = agentParam;
      }
      if (typeof hostParam === "string") {
        var parsed = normalizeHost(hostParam);
        if (parsed.ok && !parsed.isDefault) {
          state.hostRaw = parsed.host;
          state.hostDisplay = parsed.display;
          state.hostIsDefault = false;
        }
      }
      var initialHost = state.hostIsDefault ? "" : state.hostRaw;
      configurators.forEach(function (parts) {
        parts.hostInput.value = initialHost;
      });
      radioInputs.forEach(function (radio) {
        radio.checked = radio.value === state.agent;
      });
    }

    function persist() {
      try {
        if (state.hostIsDefault && state.agent === DEFAULT_AGENT) {
          window.localStorage.removeItem(STORAGE_KEY);
        } else {
          window.localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
              host: state.hostIsDefault ? "" : state.hostRaw,
              agent: state.agent,
            })
          );
        }
      } catch (err) {
        /* ignore unavailable storage */
      }
      try {
        var url = new URL(window.location.href);
        if (state.hostIsDefault) {
          url.searchParams.delete("host");
        } else {
          url.searchParams.set("host", state.hostRaw);
        }
        if (state.agent === DEFAULT_AGENT) {
          url.searchParams.delete("agent");
        } else {
          url.searchParams.set("agent", state.agent);
        }
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      } catch (err) {
        /* ignore history restrictions */
      }
    }

    function render() {
      var agent = AGENTS[state.agent] || AGENTS[DEFAULT_AGENT];
      var scopes = document.querySelectorAll("[data-service][data-port][data-env]");
      for (var i = 0; i < scopes.length; i += 1) {
        var scope = scopes[i];
        var spec = {
          service: scope.dataset.service,
          port: scope.dataset.port,
          env: scope.dataset.env,
        };
        var endpoint = scope.querySelector(".endpoint");
        if (endpoint) {
          endpoint.textContent = "http://" + state.hostDisplay + ":" + spec.port + "/mcp";
        }
        var prompt = scope.querySelector("[data-prompt]");
        if (prompt) {
          prompt.textContent = buildPrompt(spec, state.agent, state.hostDisplay, true);
        }
      }
      var allPrompt = document.getElementById("prompt-all");
      if (allPrompt) {
        allPrompt.textContent = buildAllInOne(state.agent, state.hostDisplay);
      }
      var allScript = document.getElementById("install-all-script");
      if (allScript) {
        allScript.textContent = installAllScript(state.hostDisplay);
      }
      var hostValue = state.hostIsDefault ? "" : state.hostRaw;
      configurators.forEach(function (parts) {
        if (
          parts.hostInput !== document.activeElement &&
          parts.hostInput.value !== hostValue
        ) {
          parts.hostInput.value = hostValue;
        }
        parts.hostInput.setAttribute("aria-invalid", state.showError ? "true" : "false");
        parts.hostError.hidden = !state.showError;
        if (parts.agentHint) parts.agentHint.textContent = agent.hint;
        if (parts.statusAgent) parts.statusAgent.textContent = agent.label;
        if (parts.statusHost) parts.statusHost.textContent = state.hostDisplay;
        if (parts.statusNote) {
          parts.statusNote.textContent = state.hostIsDefault ? " (example address)" : "";
        }
        if (parts.resetButton) {
          parts.resetButton.hidden = state.hostIsDefault && state.agent === DEFAULT_AGENT;
        }
      });
      radioInputs.forEach(function (radio) {
        radio.checked = radio.value === state.agent;
      });
    }

    function applyHost(raw, showErrorNow) {
      var parsed = normalizeHost(raw);
      if (parsed.ok) {
        state.hostRaw = parsed.host;
        state.hostDisplay = parsed.display;
        state.hostIsDefault = parsed.isDefault;
        state.showError = false;
      } else if (showErrorNow) {
        state.showError = true;
      }
      render();
      if (parsed.ok) persist();
    }

    configurators.forEach(function (parts) {
      parts.hostInput.addEventListener("input", function () {
        applyHost(parts.hostInput.value, false);
      });

      parts.hostInput.addEventListener("change", function () {
        applyHost(parts.hostInput.value, true);
        var parsed = normalizeHost(parts.hostInput.value);
        if (parsed.ok) {
          if (!parsed.isDefault) parts.hostInput.value = parsed.host;
          announce(
            state.hostIsDefault
              ? "Using the example server address"
              : "Showing prompts for " + state.hostDisplay
          );
        }
      });

      if (parts.resetButton) {
        parts.resetButton.addEventListener("click", function () {
          state.hostRaw = DEFAULT_HOST;
          state.hostDisplay = DEFAULT_HOST;
          state.hostIsDefault = true;
          state.agent = DEFAULT_AGENT;
          state.showError = false;
          configurators.forEach(function (other) {
            other.hostInput.value = "";
          });
          render();
          persist();
          announce("Reset to the default examples");
          parts.hostInput.focus();
        });
      }
    });

    radioInputs.forEach(function (radio) {
      radio.addEventListener("change", function () {
        if (!radio.checked) return;
        state.agent = radio.value;
        render();
        persist();
        announce("Showing " + AGENTS[state.agent].label + " prompts");
      });
    });

    var copyButtons = document.querySelectorAll("[data-copy]");
    Array.prototype.forEach.call(copyButtons, function (button) {
      button.addEventListener("click", function () {
        var target = document.getElementById(button.dataset.copy);
        if (!target) return;
        copyText(target.textContent || "").then(function (ok) {
          button.textContent = ok ? "Copied" : "Copy failed";
          button.classList.toggle("copied", ok);
          announce(ok ? "Copied install prompt to the clipboard" : "Copy failed — select the text and copy manually");
          clearTimeout(button._copyTimer);
          button._copyTimer = setTimeout(function () {
            button.textContent = "Copy";
            button.classList.remove("copied");
          }, 1600);
        });
      });
    });

    loadInitial();
    render();
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      AGENTS: AGENTS,
      DEFAULT_AGENT: DEFAULT_AGENT,
      DEFAULT_HOST: DEFAULT_HOST,
      SERVICES: SERVICES,
      TEMPLATE_SPEC: TEMPLATE_SPEC,
      THEME_KEY: THEME_KEY,
      buildAllInOne: buildAllInOne,
      buildPrompt: buildPrompt,
      installAllScript: installAllScript,
      normalizeHost: normalizeHost,
      normalizeTheme: normalizeTheme,
    };
    return;
  }

  if (typeof document === "undefined") return;

  var initialTheme = readTheme();
  applyTheme(initialTheme);

  function startSite() {
    initTheme(initialTheme);
    init();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startSite);
  } else {
    startSite();
  }
})();
