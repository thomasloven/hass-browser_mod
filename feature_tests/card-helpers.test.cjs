const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function loadHelpers(window, customElements = { get: () => undefined }, document = {}) {
  const source = fs.readFileSync("js/helpers.ts", "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require: () => ({ Unpromise: {} }),
    window,
    customElements,
    document,
    setTimeout,
    clearTimeout,
  });
  return exports;
}

test("waits for HA to register card helpers without creating a Lovelace panel", async () => {
  const timers = [];
  const window = { setTimeout: (callback) => timers.push(callback) };
  const { waitForCardHelpers } = loadHelpers(window);
  let ready = false;
  const waiting = waitForCardHelpers().then(() => { ready = true; });

  assert.equal(ready, false);
  window.loadCardHelpers = () => Promise.resolve({});
  timers.shift()();
  await waiting;
  assert.equal(ready, true);
});

test("form loading waits for helpers before creating its editor", async () => {
  const timers = [];
  let editorLoaded = false;
  const window = { setTimeout: (callback) => timers.push(callback) };
  const { loadHaForm } = loadHelpers(window);
  const loading = loadHaForm();

  window.loadCardHelpers = async () => ({
    createCardElement: async () => ({
      constructor: { getConfigElement: async () => { editorLoaded = true; } },
    }),
  });
  timers.shift()();
  await loading;
  assert.equal(editorLoaded, true);
});

test("dialog loading does not wait for a Lovelace panel", async () => {
  const base = {};
  let dialogRequested = false;
  const window = {
    loadCardHelpers: async () => ({
      showAlertDialog: (element) => { dialogRequested = element === base; },
    }),
    addEventListener: () => {},
  };
  const customElements = { get: (name) => name === "home-assistant" ? class {} : undefined };
  const document = { querySelector: () => base };
  const { loadHaDialog } = loadHelpers(window, customElements, document);

  await loadHaDialog();
  assert.equal(dialogRequested, true);
});
