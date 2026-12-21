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
  const moduleExports = {};
  vm.runInNewContext(code, { exports: moduleExports, require: requireModule, ...globals });
  return moduleExports;
}

function setup(cardKind) {
  const listeners = new Set();
  const entities = { screen: { enabled: true, entity_id: "light.browser_screen" } };
  const browserMod = {
    browserEntities: entities,
    registered: true,
    addEventListener: (name, callback) => { if (name === "browser-mod-entities-update") listeners.add(callback); },
    removeEventListener: (name, callback) => { if (name === "browser-mod-entities-update") listeners.delete(callback); },
  };
  const child = { constructor: { getConfigElement: () => {} }, setConfig() {} };
  const window = {
    browser_mod: browserMod,
    addEventListener() {},
    loadCardHelpers: async () => ({ createCardElement: () => child, createBadgeElement: () => child }),
  };
  class LitElement {
    connectedCallback() {}
    disconnectedCallback() {}
    requestUpdate() {}
    dispatchEvent(event) { this.events?.push(event); return true; }
  }
  const helpers = loadModule("js/helpers.ts", { window }, () => ({}));
  helpers.getLovelaceRoot = async () => ({});
  helpers.waitForCardHelpers = async () => {};
  // The test modules use separate VM realms; compare JSON configs by value.
  helpers.compare_deep = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const hostConfig = loadModule("js/plugin/dashboard-cards/host-config.ts", {}, () => helpers);
  const modules = {
    lit: { LitElement, html() {}, css() {}, nothing: undefined },
    "lit/decorators.js": { property: () => () => {}, state: () => () => {}, queryAsync: () => () => {} },
    "../../helpers": helpers,
    "./host-config": hostConfig,
    "@ungap/structured-clone": structuredClone,
  };
  const editorExports = loadModule(
    `js/plugin/dashboard-cards/${cardKind}-editor.ts`,
    { window, document: {} },
    (name) => modules[name] || {},
  );
  const exports = loadModule(`js/plugin/dashboard-cards/${cardKind}.ts`, { window, document: {}, Event }, (name) => modules[name] || {});
  return {
    Card: cardKind === "tile-card" ? exports.BrowserModTileCard : exports.BrowserModBadge,
    Editor: cardKind === "tile-card" ? editorExports.BrowserModTileCardEditor : editorExports.BrowserModBadgeEditor,
    browserMod,
    listeners,
    sendEntitiesUpdate: () => { for (const callback of listeners) callback(); },
  };
}

test("tile preview asks HA to recalculate its rows when entity resolution changes", () => {
  const { Card, browserMod, sendEntitiesUpdate } = setup("tile-card");
  const card = new Card();
  card.events = [];
  card.preview = true;
  card.setConfig({ type: "custom:browser-mod-tile-card", entity: "browser_entities.screen" });
  card.connectedCallback();
  assert.equal(card.getGridOptions().rows, 2);

  card._replaceEntities();
  assert.equal(card.getGridOptions().rows, 1);
  assert.equal(card.events.length, 1);
  assert.equal(card.events[0].type, "card-updated");
  assert.equal(card.events[0].bubbles, true);
  assert.equal(card.events[0].composed, true);

  browserMod.browserEntities = {};
  sendEntitiesUpdate();
  assert.equal(card.getGridOptions().rows, 2);
  assert.equal(card.events.length, 2);
  sendEntitiesUpdate();
  assert.equal(card.events.length, 2);
  card.disconnectedCallback();
});

function makeHost(tag, config) {
  let current = config;
  let assignments = 0;
  return {
    tag,
    get config() { return current; },
    set config(value) { current = value; assignments++; },
    get assignments() { return assignments; },
    closest(selector) { return selector === this.tag ? this : null; },
  };
}

for (const [kind, hostTag, cardType, marker] of [
  ["tile-card", "hui-card", "custom:browser-mod-tile-card", "browser_mod_tile_card"],
  ["badge", "hui-badge", "custom:browser-mod-badge", "browser_mod_badge"],
]) {
  test(`${kind} updates the HA wrapper through the skeleton overlay and avoids a feedback loop`, () => {
    const { Card } = setup(kind);
    const config = {
      type: cardType,
      entity: "browser_entities.screen",
      visibility: [{ condition: "state", entity: "browser_entities.screen", state: "on" }],
      extra_option: "keep me",
    };
    const host = makeHost(hostTag, config);
    const overlay = { closest: (selector) => host.closest(selector) };
    const card = new Card();
    card.parentElement = overlay;
    card.setConfig(config);
    card.connectedCallback();
    card._replaceEntities();

    assert.equal(host.config.entity, "light.browser_screen");
    assert.equal(host.config.visibility[0].entity, "light.browser_screen");
    assert.equal(host.config.extra_option, "keep me");
    assert.equal(host.config[marker], true);
    assert.equal(overlay.config, undefined);
    assert.equal(host.assignments, 1);
    card.setConfig(host.config);
    card._replaceEntities();
    assert.equal(host.assignments, 1);

    // HA may recreate a preview using the marked config.
    const recreated = new Card();
    recreated.parentElement = overlay;
    recreated.setConfig(host.config);
    recreated.connectedCallback();
    recreated._replaceEntities();
    assert.equal(recreated._config.entity, "light.browser_screen");
    assert.equal(recreated._config[marker], undefined);
    assert.equal(host.assignments, 1);
  });

  test(`${kind} updates resolved visibility when Browser Mod entity mappings change`, () => {
    const { Card, browserMod, listeners, sendEntitiesUpdate } = setup(kind);
    const config = {
      type: cardType,
      entity: "browser_entities.screen",
      visibility: [{ condition: "state", entity: "browser_entities.screen", state: "on" }],
    };
    const host = makeHost(hostTag, config);
    const card = new Card();
    card.parentElement = { closest: (selector) => host.closest(selector) };
    card.setConfig(config);
    card.connectedCallback();
    card._replaceEntities();
    browserMod.browserEntities = { screen: { enabled: true, entity_id: "light.new_screen" } };
    sendEntitiesUpdate();
    assert.equal(host.config.entity, "light.new_screen");
    assert.equal(host.config.visibility[0].entity, "light.new_screen");
    assert.equal(card._config.entity, "light.new_screen");
    assert.equal(host.assignments, 2);
    card.disconnectedCallback();
    assert.equal(listeners.size, 0);
  });

  test(`${kind} clears stale entity and visibility mappings when all mappings disappear`, () => {
    const { Card, browserMod, sendEntitiesUpdate } = setup(kind);
    const config = {
      type: cardType,
      entity: "browser_entities.screen",
      visibility: [{ condition: "state", entity: "browser_entities.screen", state: "on" }],
    };
    const host = makeHost(hostTag, config);
    const card = new Card();
    card.parentElement = { closest: (selector) => host.closest(selector) };
    card.setConfig(config);
    card.connectedCallback();
    card._replaceEntities();
    assert.equal(host.config.entity, "light.browser_screen");
    assert.equal(card._entitiesResolved, true);

    browserMod.browserEntities = {};
    sendEntitiesUpdate();
    assert.equal(card._entitiesResolved, false);
    assert.equal(card._config.entity, "browser_entities.screen");
    assert.equal(host.config.entity, "browser_entities.screen");
    assert.equal(host.config.visibility[0].entity, "browser_entities.screen");

    browserMod.browserEntities = { screen: { enabled: true, entity_id: "light.restored_screen" } };
    sendEntitiesUpdate();
    assert.equal(card._entitiesResolved, true);
    assert.equal(card._config.entity, "light.restored_screen");
    assert.equal(host.config.entity, "light.restored_screen");
    assert.equal(host.config.visibility[0].entity, "light.restored_screen");
    card.disconnectedCallback();
  });

  test(`${kind} clears stale mappings when an entity is disabled or removed individually`, () => {
    const { Card, browserMod, sendEntitiesUpdate } = setup(kind);
    const config = { type: cardType, entity: "browser_entities.screen" };
    const host = makeHost(hostTag, config);
    const card = new Card();
    card.parentElement = { closest: (selector) => host.closest(selector) };
    card.setConfig(config);
    card.connectedCallback();
    card._replaceEntities();

    browserMod.browserEntities = {
      screen: { enabled: false, entity_id: "light.browser_screen" },
      camera: { enabled: true, entity_id: "camera.browser" },
    };
    sendEntitiesUpdate();
    assert.equal(card._entitiesResolved, false);
    assert.equal(host.config.entity, "browser_entities.screen");

    browserMod.browserEntities = { camera: { enabled: true, entity_id: "camera.browser" } };
    sendEntitiesUpdate();
    assert.equal(card._entitiesResolved, false);
    assert.equal(card._config.entity, "browser_entities.screen");
    assert.equal(host.config.entity, "browser_entities.screen");
    card.disconnectedCallback();
  });

  test(`${kind} retains source placeholders after HA recreates a preview`, () => {
    const { Card, browserMod, sendEntitiesUpdate } = setup(kind);
    const config = {
      type: cardType,
      entity: "browser_entities.screen",
      visibility: [{ condition: "state", entity: "browser_entities.screen", state: "on" }],
    };
    const host = makeHost(hostTag, config);
    const overlay = { closest: (selector) => host.closest(selector) };
    const original = new Card();
    original.preview = true;
    original.parentElement = overlay;
    original.setConfig(config);
    original.connectedCallback();
    original._replaceEntities();
    original.disconnectedCallback();

    const recreated = new Card();
    recreated.preview = true;
    recreated.parentElement = overlay;
    recreated.setConfig(host.config);
    recreated.connectedCallback();
    recreated._replaceEntities();
    browserMod.browserEntities = { screen: { enabled: true, entity_id: "light.new_screen" } };
    sendEntitiesUpdate();
    assert.equal(recreated._config.entity, "light.new_screen");
    assert.equal(host.config.entity, "light.new_screen");
    assert.equal(host.config.visibility[0].entity, "light.new_screen");
    recreated.disconnectedCallback();

    const recreatedAgain = new Card();
    recreatedAgain.parentElement = overlay;
    recreatedAgain.setConfig(host.config);
    recreatedAgain.connectedCallback();
    recreatedAgain._replaceEntities();
    browserMod.browserEntities = { screen: { enabled: true, entity_id: "light.third_screen" } };
    sendEntitiesUpdate();
    assert.equal(recreatedAgain._config.entity, "light.third_screen");
    assert.equal(host.config.visibility[0].entity, "light.third_screen");
    recreatedAgain.disconnectedCallback();
  });

  test(`${kind} leaves an unrelated HA wrapper unchanged`, () => {
    const { Card } = setup(kind);
    const host = makeHost(hostTag, { type: "custom:other-card" });
    const card = new Card();
    card.parentElement = { closest: (selector) => host.closest(selector) };
    card.setConfig({ type: cardType, entity: "browser_entities.screen" });
    card.connectedCallback();
    card._replaceEntities();
    assert.equal(host.assignments, 0);
  });

  test(`${kind} handles a direct wrapper and mappings arriving after connection`, () => {
    const { Card, browserMod, sendEntitiesUpdate } = setup(kind);
    browserMod.browserEntities = {};
    const config = { type: cardType, entity: "browser_entities.screen" };
    const host = makeHost(hostTag, config);
    const card = new Card();
    card.parentElement = host;
    card.setConfig(config);
    card.connectedCallback();
    card._replaceEntities();
    assert.equal(host.config.entity, "browser_entities.screen");
    assert.equal(card._entitiesResolved, false);
    assert.equal(host.assignments, 1);
    browserMod.browserEntities = { screen: { enabled: true, entity_id: "light.late_screen" } };
    sendEntitiesUpdate();
    assert.equal(host.config.entity, "light.late_screen");
    assert.equal(card._config.entity, "light.late_screen");
    assert.equal(host.assignments, 2);
  });

  test(`${kind} editor and preview follow Browser Mod entity mapping changes`, async () => {
    const { Card, Editor, browserMod, listeners, sendEntitiesUpdate } = setup(kind);
    const config = { type: cardType, entity: "browser_entities.screen", extra_option: "keep me" };
    const host = makeHost(hostTag, config);
    const preview = new Card();
    preview.preview = true;
    preview.parentElement = { closest: (selector) => host.closest(selector) };
    preview.setConfig(config);
    preview.connectedCallback();
    preview._replaceEntities();

    const editor = new Editor();
    const entitiesProperty = kind === "tile-card" ? "_tileCardEntities" : "_badgeEntities";
    editor.setConfig(config);
    editor.connectedCallback();
    assert.equal(editor._getEntity(editor._config.entity), "light.browser_screen");

    browserMod.browserEntities = {
      screen: { enabled: true, entity_id: "light.new_screen" },
      camera: { enabled: true, entity_id: "camera.browser" },
    };
    sendEntitiesUpdate();
    assert.equal(editor[entitiesProperty].camera.entity_id, "camera.browser");
    assert.equal(editor._getEntity(editor._config.entity), "light.new_screen");
    assert.equal(editor._config.extra_option, "keep me");
    assert.equal(editor._config.entity, "browser_entities.screen");
    assert.equal(host.config.entity, "light.new_screen");

    editor.disconnectedCallback();
    preview.disconnectedCallback();
    assert.equal(listeners.size, 0);
  });
}
