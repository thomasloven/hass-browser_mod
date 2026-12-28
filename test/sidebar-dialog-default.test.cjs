const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync("js/config_panel/sidebar-settings-custom-selector.ts", "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const moduleExports = {};
vm.runInNewContext(compiled, { exports: moduleExports, require: () => ({}) });
const prepareDialog = moduleExports.SidebarSettingsCustomSelector.prototype.prepareDialog;

for (const property of ["hass", "_config"]) {
  test(`masks and updates the dialog's ${property} without changing user data`, () => {
    const updates = [];
    const initial = { userData: { default_panel: "dashboard-a", other: true } };
    const dialog = { [property]: initial, willUpdate: (...args) => updates.push(args) };
    prepareDialog(dialog);
    dialog.willUpdate(new Map());

    const masked = dialog[property];
    assert.notEqual(masked.userData.default_panel, "dashboard-a");
    assert.ok(masked.userData.default_panel);
    assert.equal(masked.userData.other, true);
    assert.equal(initial.userData.default_panel, "dashboard-a");
    assert.equal(dialog[property], masked);

    const next = { userData: { default_panel: "dashboard-b" } };
    dialog[property] = next;
    dialog.willUpdate(new Map());
    assert.equal(dialog[property].userData.default_panel, masked.userData.default_panel);
    assert.equal(next.userData.default_panel, "dashboard-b");
    assert.equal(updates.length, 2);
    const updated = dialog[property];
    dialog.willUpdate(new Map());
    assert.equal(dialog[property], updated);
  });
}

test("accepts data supplied after the dialog is created", () => {
  const dialog = { requestUpdate() {} };
  prepareDialog(dialog);
  assert.equal(dialog._config, undefined);
  dialog._config = { systemData: { default_panel: "home" } };
  dialog.willUpdate(new Map());
  assert.ok(dialog._config.userData.default_panel);
});

test("does not shadow Lit reactive property accessors", async () => {
  const { ReactiveElement } = await import("@lit/reactive-element");
  class Dialog extends ReactiveElement {
    static properties = { hass: {}, _config: {} };
    constructor() {
      super();
      this.hass = { userData: { default_panel: "dashboard-a" } };
    }
    createRenderRoot() { return this; }
  }
  Dialog.finalize();
  const dialog = new Dialog();
  prepareDialog(dialog);
  assert.equal(Object.hasOwn(dialog, "hass"), false);
  assert.equal(Object.hasOwn(dialog, "_config"), false);
  dialog.connectedCallback();
  await dialog.updateComplete;
  assert.equal(dialog.hass.userData.default_panel, "__browser_mod_no_default__/");
  dialog._config = { userData: { default_panel: "dashboard-b" } };
  await dialog.updateComplete;
  assert.equal(dialog._config.userData.default_panel, "__browser_mod_no_default__/");
});

test("preparing the dialog prevents a native settings load", async () => {
  let loads = 0;
  const dialog = { _getData() { loads++; }, requestUpdate() {} };
  prepareDialog(dialog);
  await dialog._getData();
  assert.equal(loads, 0);
});
