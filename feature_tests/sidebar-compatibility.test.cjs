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

function sidebarUpdater(sidebar, stored, logger = console) {
  const window = { addEventListener() {} };
  const localStorage = { getItem: (key) => stored[key] ?? null };
  const helpers = {
    selectTree: async () => sidebar,
    runOnce: () => () => {},
  };
  const modules = { "../helpers": helpers, "./overlay-icon": { OverlayIcon: class {} } };
  const { AutoSettingsMixin } = loadModule("js/plugin/frontend-settings.ts", {
    window,
    localStorage,
    document: { body: {} },
    console: logger,
  }, (name) => modules[name] || {});
  return AutoSettingsMixin(class {}).prototype._updateSidebarPanels;
}

test("panel titles use Browser Mod hass when HA's panel no longer exposes it", () => {
  const window = { addEventListener() {} };
  const { PanelStateMixin } = loadModule("js/plugin/panel.ts", { window });
  class Base {
    constructor() { this.connectionPromise = { then() {} }; }
    addEventListener() {}
  }
  const panelState = new (PanelStateMixin(Base))();
  panelState.hass = { localize: (key) => key === "panel.profile" ? "Localized profile" : "" };
  assert.equal(panelState._panelTitle({ panel: { url_path: "profile", title: "Profile" } }), "Localized profile");
  assert.equal(panelState._panelTitle({ panel: { url_path: "history", title: "History" } }), "History");
  assert.equal(panelState._panelTitle(undefined), "");
});

test("sidebar refresh respects synced user data and falls back per field to Browser Mod settings", async () => {
  const sidebar = {};
  const update = sidebarUpdater(sidebar, {
    sidebarPanelOrder: '["browser_order"]',
    sidebarHiddenPanels: '["browser_hidden"]',
  });
  const requests = [];
  const ctx = {
    _sidebarUpdateGeneration: 0,
    connection: { sendMessagePromise: async (request) => { requests.push(request); return { value: { panelOrder: ["user_order"] } }; } },
  };
  await update.call(ctx);
  assert.equal(requests[0].type, "frontend/get_user_data");
  assert.equal(requests[0].key, "sidebar");
  assert.deepEqual(Array.from(sidebar._panelOrder), ["user_order"]);
  assert.deepEqual(Array.from(sidebar._hiddenPanels), ["browser_hidden"]);
});

test("sidebar refresh treats missing or invalid legacy settings as empty", async () => {
  const sidebar = {};
  const update = sidebarUpdater(sidebar, { sidebarPanelOrder: "invalid", sidebarHiddenPanels: '{"not":"an array"}' });
  const ctx = { _sidebarUpdateGeneration: 0, connection: { sendMessagePromise: async () => ({ value: null }) } };
  await update.call(ctx);
  assert.deepEqual(Array.from(sidebar._panelOrder), []);
  assert.deepEqual(Array.from(sidebar._hiddenPanels), []);
});

test("explicit empty synced settings override Browser Mod settings", async () => {
  const sidebar = {};
  const update = sidebarUpdater(sidebar, { sidebarPanelOrder: '["browser"]', sidebarHiddenPanels: '["history"]' });
  const ctx = {
    _sidebarUpdateGeneration: 0,
    connection: { sendMessagePromise: async () => ({ value: { panelOrder: [], hiddenPanels: [] } }) },
  };
  await update.call(ctx);
  assert.deepEqual(Array.from(sidebar._panelOrder), []);
  assert.deepEqual(Array.from(sidebar._hiddenPanels), []);
});

test("a failed profile read leaves the current sidebar settings intact", async () => {
  const sidebar = { _panelOrder: ["existing"], _hiddenPanels: ["history"] };
  const warnings = [];
  const update = sidebarUpdater(sidebar, { sidebarPanelOrder: '["browser"]' }, { warn: (...args) => warnings.push(args) });
  const ctx = {
    _sidebarUpdateGeneration: 0,
    connection: { sendMessagePromise: async () => { throw new Error("disconnected"); } },
  };
  await update.call(ctx);
  assert.deepEqual(sidebar._panelOrder, ["existing"]);
  assert.deepEqual(sidebar._hiddenPanels, ["history"]);
  assert.equal(warnings.length, 1);
});

test("an older sidebar refresh cannot overwrite a newer result", async () => {
  const sidebar = {};
  const update = sidebarUpdater(sidebar, {});
  const requests = [];
  const ctx = {
    _sidebarUpdateGeneration: 0,
    connection: { sendMessagePromise: () => new Promise((resolve) => requests.push(resolve)) },
  };
  const oldUpdate = update.call(ctx);
  await new Promise(setImmediate);
  const newUpdate = update.call(ctx);
  await new Promise(setImmediate);
  assert.equal(requests.length, 2);
  requests[1]({ value: { panelOrder: ["new"], hiddenPanels: [] } });
  await newUpdate;
  requests[0]({ value: { panelOrder: ["old"], hiddenPanels: [] } });
  await oldUpdate;
  assert.deepEqual(Array.from(sidebar._panelOrder), ["new"]);
});

test("Browser Mod's sidebar editor keeps its selected settings when HA opens it", async () => {
  const saved = [];
  const events = new Map();
  let nativeLoads = 0;
  let nativeSaves = 0;
  let removed = false;
  const dialog = {
    _getData: () => { nativeLoads++; },
    _save: () => { nativeSaves++; },
    _initDirtyTracking(_options, value) { this.initial = value; },
    set _open(value) { this.open = value; if (value) this._getData(); },
    get _open() { return this.open; },
    focus() {},
    remove() { removed = true; },
    closeDialog() { this.open = false; },
    addEventListener(name, callback) { events.set(name, callback); },
  };
  const base = { shadowRoot: { appendChild(element) { assert.equal(element, dialog); } } };
  const listeners = new Map();
  const window = {
    browser_mod: {
      getSetting: (key) => ({ global: key === "sidebarPanelOrder" ? '["lovelace"]' : '["history"]' }),
      setSetting: (...args) => saved.push(args),
    },
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name, callback) => { if (listeners.get(name) === callback) listeners.delete(name); },
  };
  const history = { state: {}, replaceState() {}, pushState() {} };
  const helpers = { hass_base_el: async () => base };
  const { SidebarSettingsCustomSelector } = loadModule("js/config_panel/sidebar-settings-custom-selector.ts", {
    window,
    document: { createElement: () => dialog },
    customElements: { get: () => class {} },
    history,
  }, (name) => name === "../helpers" ? helpers : {});
  const selector = new SidebarSettingsCustomSelector({});
  selector._type = "global";
  await selector.setupDialog();
  assert.equal(nativeLoads, 0);
  assert.equal(saved.length, 0);
  assert.deepEqual(Array.from(dialog._order), ["lovelace"]);
  assert.deepEqual(Array.from(dialog._hidden), ["history"]);
  assert.deepEqual(Array.from(dialog.initial.order), ["lovelace"]);
  await dialog._save();
  assert.equal(nativeSaves, 0);
  assert.equal(saved.length, 1);
  assert.equal(saved[0][0], "global");
  assert.equal(saved[0][2].sidebarPanelOrder, '["lovelace"]');
  assert.equal(saved[0][2].sidebarHiddenPanels, '["history"]');
  events.get("dialog-closed")({ detail: { dialog: "dialog-edit-sidebar" } });
  assert.equal(removed, true);
  assert.equal(listeners.has("popstate"), false);
});
