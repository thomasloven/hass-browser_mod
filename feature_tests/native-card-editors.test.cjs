const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function loadModule(path, globals, requireModule = () => ({})) {
  const source = fs.readFileSync(path, "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
  }).outputText;
  const moduleExports = {};
  vm.runInNewContext(code, { exports: moduleExports, require: requireModule, ...globals });
  return moduleExports;
}

class TestEvent {
  constructor(type, options) { this.type = type; this.detail = options?.detail; }
}

function setupNativeEditor(kind) {
  const calls = [];
  const registrations = new Map();
  const handler = {
    normalizeConfig(config) {
      calls.push("normalize");
      const { name, ...rest } = config;
      return name ? { ...rest, primary: [{ type: "text", text: name }] } : rest;
    },
    configToData(config) { return { ...config, content_layout: "horizontal" }; },
    async getSchema(data) {
      calls.push(`schema:${data.entity}`);
      return { tabs: [
        { name: "essentials", schema: [{ name: "entity" }, { name: "primary" }, { name: "secondary" }] },
        { name: "appearance", schema: [{ name: "icon" }] },
      ] };
    },
    getActions() { return { tap_action: { default: "more-info" } }; },
  };
  const tile = { constructor: {
    getConfigElement: async () => { calls.push("shared-editor"); },
    getConfigEditor: async () => { calls.push("tile-editor"); return handler; },
  } };
  const badge = { constructor: { getConfigEditor: async () => { calls.push("badge-editor"); return handler; } } };
  const window = { loadCardHelpers: async () => ({
    createCardElement: async () => tile,
    createBadgeElement: async () => badge,
  }) };
  class LitElement {
    constructor() { this.isConnected = true; this.events = []; }
    connectedCallback() {}
    disconnectedCallback() {}
    updated() {}
    dispatchEvent(event) { this.events.push(event); }
  }
  const html = (strings, ...values) => ({ strings: Array.from(strings), values });
  const modules = {
    lit: { LitElement, html, css: () => ({}), nothing: null },
    "lit/decorators.js": { property: () => () => {}, state: () => () => {}, query: () => () => {} },
    "../../helpers": { waitForCardHelpers: async () => {} },
  };
  const customElements = {
    get: (name) => registrations.get(name),
    define: (name, value) => registrations.set(name, value),
  };
  const { BrowserModNativeConfigEditor } = loadModule("js/plugin/dashboard-cards/native-config-editor.ts", {
    window, customElements, CustomEvent: TestEvent, console,
  }, (name) => modules[name] || {});
  const component = new BrowserModNativeConfigEditor();
  component.elementType = kind;
  component.hass = { states: { "sensor.browser": { state: "ready" } }, localize: (key) => key };
  component.entity = "sensor.browser";
  component.config = { type: "custom:browser-mod-test", entity: "browser_entities.browserID", name: "Legacy name", card_mod: { style: "test" } };
  return { component, calls, handler };
}

for (const kind of ["card", "badge"]) {
  test(`${kind} loads HA's schema editor, excludes its entity selector and preserves extension data`, async () => {
    const { component, calls } = setupNativeEditor(kind);
    await component._loadEditor();
    assert.ok(calls.includes("shared-editor"));
    assert.ok(calls.includes(kind === "badge" ? "badge-editor" : "tile-editor"));
    assert.equal(component._content.data.type, kind === "badge" ? "entity" : "tile");
    assert.equal(component._content.data.entity, "sensor.browser");
    assert.equal(component._content.data.primary[0].text, "Legacy name");
    assert.equal(component._content.data.card_mod.style, "test");
    assert.deepEqual(Array.from(component._content.tabs[0].schema, (field) => field.name), ["primary", "secondary"]);
    assert.ok(component._content.actions.tap_action);
    let configured;
    component._configEditor = { setConfig: (config) => { configured = config; } };
    component.updated(new Map([["_nativeConfig", undefined]]));
    assert.equal(configured.entity, "sensor.browser");
    assert.ok(component.render().strings.join("").includes("hui-config-editor"));
  });
}

test("native editor ignores an outdated asynchronous schema result", async () => {
  const { component, handler } = setupNativeEditor("card");
  await component._loadEditor();
  const pending = [];
  handler.getSchema = (data) => new Promise((resolve) => pending.push({ entity: data.entity, resolve }));
  component.entity = "sensor.old";
  const oldRefresh = component._refreshContent();
  component.entity = "sensor.new";
  const newRefresh = component._refreshContent();
  pending[1].resolve({ schema: [{ name: "entity" }, { name: "new" }] });
  await newRefresh;
  pending[0].resolve({ schema: [{ name: "entity" }, { name: "old" }] });
  await oldRefresh;
  assert.equal(component._content.data.entity, "sensor.new");
  assert.equal(component._content.tabs[0].schema[0].name, "new");
});

test("native editor ignores schema results after disconnection", async () => {
  const { component, handler } = setupNativeEditor("card");
  await component._loadEditor();
  const previous = component._content;
  let finish;
  handler.getSchema = () => new Promise((resolve) => { finish = resolve; });
  const refresh = component._refreshContent();
  component.disconnectedCallback();
  finish({ schema: [{ name: "new" }] });
  await refresh;
  assert.equal(component._content, previous);
});

test("displaying a Browser Mod badge does not call the removed badge getConfigElement API", async () => {
  let editorCalls = 0;
  const badge = { constructor: { getConfigElement: () => { editorCalls++; } } };
  const window = {
    addEventListener() {},
    loadCardHelpers: async () => ({ createBadgeElement: () => badge }),
  };
  const modules = {
    lit: { LitElement: class {}, html() {}, css() {}, nothing: null },
    "lit/decorators.js": { property: () => () => {}, state: () => () => {} },
    "../../helpers": { waitForCardHelpers: async () => {} },
    "@ungap/structured-clone": structuredClone,
  };
  const exports = loadModule("js/plugin/dashboard-cards/badge.ts", { window }, (name) => modules[name] || {});
  const component = new exports.BrowserModBadge();
  await component._badge;
  await new Promise(setImmediate);
  assert.equal(editorCalls, 0);
});

for (const [kind, className, callback] of [
  ["tile-card", "BrowserModTileCardEditor", "_tileCardConfigChanged"],
  ["badge", "BrowserModBadgeEditor", "_badgeConfigChanged"],
]) {
  test(`${kind} restores its custom type and browser entity after a native edit`, () => {
    class LitElement { constructor() { this.events = []; } dispatchEvent(event) { this.events.push(event); } }
    const modules = {
      lit: { LitElement, html() {}, css() {}, nothing: null },
      "lit/decorators.js": { property: () => () => {}, state: () => () => {} },
      "../../helpers": {},
    };
    const window = {};
    const exports = loadModule(`js/plugin/dashboard-cards/${kind}-editor.ts`, { window, CustomEvent: TestEvent }, (name) => modules[name] || {});
    const component = new exports[className]();
    const originalType = kind === "badge" ? "custom:browser-mod-badge" : "custom:browser-mod-tile-card";
    component.setConfig({ type: originalType, entity: "browser_entities.browserID", card_mod: { style: "test" } });
    component[callback]({
      stopPropagation() {},
      detail: { config: { type: kind === "badge" ? "entity" : "tile", entity: "sensor.browser", card_mod: { style: "test" }, primary: "name" } },
    });
    assert.equal(component._config.type, originalType);
    assert.equal(component._config.entity, "browser_entities.browserID");
    assert.equal(component._config.card_mod.style, "test");
    assert.equal(component.events[0].detail.config.primary, "name");
  });

  test(`${kind} editor updates browser entity resolution and removes its listener`, () => {
    class LitElement { connectedCallback() {} disconnectedCallback() {} }
    const modules = {
      lit: { LitElement, html() {}, css() {}, nothing: null },
      "lit/decorators.js": { property: () => () => {}, state: () => () => {} },
      "../../helpers": {},
    };
    const listeners = new Set();
    const window = { browser_mod: {
      browserEntities: {},
      addEventListener: (_name, callback) => listeners.add(callback),
      removeEventListener: (_name, callback) => listeners.delete(callback),
    } };
    const exports = loadModule(`js/plugin/dashboard-cards/${kind}-editor.ts`, { window }, (name) => modules[name] || {});
    const component = new exports[className]();
    component.setConfig({ entity: "browser_entities.browserID" });
    component.connectedCallback();
    assert.equal(component._getEntity("browser_entities.browserID"), "");
    window.browser_mod.browserEntities = { browserID: { enabled: true, entity_id: "sensor.browser" } };
    for (const listener of listeners) listener();
    assert.equal(component._getEntity("browser_entities.browserID"), "sensor.browser");
    component.disconnectedCallback();
    assert.equal(listeners.size, 0);
  });
}
