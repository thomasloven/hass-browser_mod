const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function loadModule(path, globals, requireModule = () => ({})) {
  const source = fs.readFileSync(path, "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      experimentalDecorators: true,
    },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: requireModule, ...globals });
  return exports;
}

test("loads ha-form through the button-card editor", async () => {
  const calls = [];
  const window = {
    loadCardHelpers: async () => ({
      createCardElement: async (config) => {
        calls.push(config.type);
        return { constructor: { getConfigElement: async () => calls.push("editor") } };
      },
    }),
  };
  const { loadHaForm } = loadModule("js/helpers.ts", {
    window,
    customElements: { get: () => undefined },
  });
  await loadHaForm();
  assert.deepEqual(calls, ["button", "editor"]);
});

test("loads the expansion panel through HA's grid card editor", async () => {
  const calls = [];
  let releaseHelpers;
  const helpersReady = new Promise((resolve) => { releaseHelpers = resolve; });
  const window = {};
  const helpers = {
    createCardElement: async (config) => {
      calls.push(config.type);
      return { constructor: { getConfigElement: async () => calls.push("editor") } };
    },
  };
  const customElements = {
    get: () => undefined,
    whenDefined: async (tag) => calls.push(tag),
  };
  const { loadHaExpansionPanel } = loadModule(
    "js/config_panel/load-expansion-panel.ts",
    { window, customElements },
    () => ({ waitForCardHelpers: () => helpersReady }),
  );
  const loading = loadHaExpansionPanel();
  assert.deepEqual(calls, []);
  window.loadCardHelpers = async () => helpers;
  releaseHelpers();
  await loading;
  assert.deepEqual(calls, ["grid", "editor", "ha-expansion-panel"]);
});

test("does not reload an expansion panel already registered by HA", async () => {
  const { loadHaExpansionPanel } = loadModule("js/config_panel/load-expansion-panel.ts", {
    window: {},
    customElements: { get: () => class {} },
  });
  await loadHaExpansionPanel();
});

test("settings table accepts a first hass assignment after its initial render", () => {
  const lit = { LitElement: class {}, html: () => {}, css: () => {}, nothing: undefined };
  const decorators = { property: () => () => {} };
  const helpers = { debounce: (fn) => fn, compare_deep: () => true };
  const requireModule = (name) => {
    if (name === "lit") return lit;
    if (name === "lit/decorators.js") return decorators;
    if (name === "../helpers") return helpers;
    return {};
  };
  const { BrowserModSettingsTable } = loadModule("js/config_panel/browser-mod-settings-table.ts", {}, requireModule);
  const table = new BrowserModSettingsTable();
  table.hass = {};
  assert.equal(table.shouldUpdate(new Map([["hass", undefined]])), true);
  assert.equal(table.shouldUpdate(new Map([["hass", {}]])), false);
});
