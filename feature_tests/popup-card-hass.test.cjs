const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync("js/plugin/popup-card-hass.ts", "utf8");
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const moduleExports = {};
class TestEvent {
  constructor(type, options) { this.type = type; Object.assign(this, options); }
}
vm.runInNewContext(code, { exports: moduleExports, CustomEvent: TestEvent });
const { PopupCardHass } = moduleExports;

test("forwards independent state snapshots to a custom popup card", () => {
  const events = [];
  const host = { dispatchEvent: (event) => events.push(event) };
  const controller = new PopupCardHass(host);
  const initialStates = { "sensor.test": { state: "one" } };
  let reads = 0;
  const hass = Object.defineProperty({ language: "en" }, "states", {
    enumerable: true,
    get() { reads++; return initialStates; },
  });
  const card = {};
  controller.setHass(hass);
  controller.setCard(card, true);
  assert.equal(card.hass.states, initialStates);
  assert.notEqual(card.hass, hass);
  const firstHass = card.hass;
  controller.connected();
  controller.setOpen(true);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "context-request");
  assert.equal(events[0].context, "states");
  assert.equal(events[0].subscribe, true);

  let unsubscribed = 0;
  const unsubscribe = () => { unsubscribed++; };
  const newStates = { "sensor.test": { state: "two" } };
  events[0].callback(newStates, unsubscribe);
  assert.equal(reads, 1);
  assert.notEqual(card.hass, firstHass);
  assert.equal(firstHass.states, initialStates);
  assert.equal(card.hass.states, newStates);
  const latest = card.hass;
  events[0].callback(newStates, unsubscribe);
  assert.equal(card.hass, latest);

  const nextHass = Object.defineProperty({ language: "fr" }, "states", {
    enumerable: true,
    get() { throw new Error("should reuse the context snapshot"); },
  });
  controller.setHass(nextHass);
  assert.equal(card.hass.language, "fr");
  assert.equal(card.hass.states, newStates);
  controller.setOpen(false);
  assert.equal(unsubscribed, 1);
});

test("subscribes only for an open, connected custom card and cleans up", () => {
  const events = [];
  const controller = new PopupCardHass({ dispatchEvent: (event) => events.push(event) });
  const hass = { states: {} };
  const builtIn = {};
  controller.setHass(hass);
  controller.setCard(builtIn, false);
  controller.connected();
  controller.setOpen(true);
  assert.equal(events.length, 0);
  assert.equal(builtIn.hass, hass);

  const custom = {};
  controller.setCard(custom, true);
  assert.equal(events.length, 1);
  controller.connected();
  controller.setOpen(true);
  assert.equal(events.length, 1);
  let unsubscribed = 0;
  events[0].callback({}, () => { unsubscribed++; });
  controller.disconnected();
  assert.equal(unsubscribed, 1);
  controller.connected();
  assert.equal(events.length, 2);
  controller.setOpen(false);
  let staleUnsubscribed = 0;
  events[1].callback({}, () => { staleUnsubscribed++; });
  assert.equal(staleUnsubscribed, 1);
});

test("replacing a custom card closes the old subscription and updates the new card", () => {
  const events = [];
  const controller = new PopupCardHass({ dispatchEvent: (event) => events.push(event) });
  controller.setHass({ states: {} });
  controller.connected();
  controller.setOpen(true);
  controller.setCard({}, true);
  let unsubscribed = 0;
  events[0].callback({}, () => { unsubscribed++; });
  const replacement = {};
  controller.setCard(replacement, true);
  assert.equal(unsubscribed, 1);
  assert.equal(events.length, 2);
  const states = { "sensor.test": { state: "changed" } };
  events[1].callback(states, () => {});
  assert.equal(replacement.hass.states, states);
});

test("popup forwards state and root hass changes to its custom card until close", async () => {
  const events = [];
  const card = { localName: "demo-card", addEventListener() {} };
  const never = new Promise(() => {});
  class LitElement {
    constructor() {
      this.updateComplete = never;
      this.style = { removeProperty() {} };
    }
    connectedCallback() {}
    disconnectedCallback() {}
    updated() {}
    addEventListener() {}
    dispatchEvent(event) { events.push(event); return true; }
  }
  const browserMod = { hass: { states: {} }, dispatchEvent() {} };
  const window = { browser_mod: browserMod, loadCardHelpers: async () => ({ createCardElement: async () => card }) };
  const modules = {
    lit: { LitElement, html() {}, css() {} },
    "lit/decorators.js": { property: () => () => {}, query: () => () => {}, state: () => () => {} },
    "../helpers": { waitForCardHelpers: async () => {} },
    "./popup-card-hass": { PopupCardHass },
    "../object-selector-monitor": { ObjectSelectorMonitor: class { stopMonitoring() {} } },
  };
  const popupSource = fs.readFileSync("js/plugin/popup-dialog.ts", "utf8");
  const popupCode = ts.transpileModule(popupSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
  }).outputText;
  const popupExports = {};
  vm.runInNewContext(popupCode, {
    exports: popupExports,
    require: (name) => modules[name] || {},
    window,
    customElements: { get: () => class {}, whenDefined: () => never },
    CustomEvent: TestEvent,
    clearTimeout,
  });

  const popup = new popupExports.BrowserModPopup();
  popup.hass = browserMod.hass;
  popup.connectedCallback();
  await popup._build_card({ type: "custom:demo-card" });
  popup.openDialog();
  assert.equal(events.length, 1);
  const states = { "sensor.test": { state: "changed" } };
  let unsubscribed = 0;
  events[0].callback(states, () => { unsubscribed++; });
  assert.equal(card.hass.states, states);
  popup.hass = { language: "fr", states: {} };
  popup.updated(new Map([["hass", browserMod.hass]]));
  assert.equal(card.hass.language, "fr");
  assert.equal(card.hass.states, states);
  await popup.closeDialog();
  assert.equal(unsubscribed, 1);
});
