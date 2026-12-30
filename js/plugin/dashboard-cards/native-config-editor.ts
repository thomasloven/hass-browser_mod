import { css, html, LitElement, nothing, PropertyValues } from "lit";
import { property, query, state } from "lit/decorators.js";
import { waitForCardHelpers } from "../../helpers";

/** Hosts Home Assistant's schema-based Tile or Entity Badge editor. */
export class BrowserModNativeConfigEditor extends LitElement {
  @property({ attribute: false }) hass;
  @property({ attribute: false }) config;
  @property() entity = "";
  @property() elementType: "card" | "badge" = "card";

  @state() private _editor;
  @state() private _content;
  @state() private _nativeConfig;
  @state() private _tab = "";
  @state() private _error = "";
  @query("hui-config-editor") private _configEditor: any;
  private _generation = 0;

  connectedCallback(): void {
    super.connectedCallback();
    this._loadEditor();
  }

  disconnectedCallback(): void {
    this._generation++;
    super.disconnectedCallback();
  }

  private async _loadEditor(): Promise<void> {
    const generation = ++this._generation;
    try {
      await waitForCardHelpers();
      const helpers = await window.loadCardHelpers();
      // HA's Tile editor loads hui-config-editor and its feature selectors.
      const tile = await helpers.createCardElement({ type: "tile", entity: "sun.sun" });
      await tile.constructor.getConfigElement();
      const element = this.elementType === "badge"
        ? await helpers.createBadgeElement({ type: "entity", entity: "sun.sun" })
        : tile;
      const editor = await element.constructor.getConfigEditor();
      if (generation !== this._generation || !this.isConnected) return;
      this._editor = editor;
      this._error = "";
      await this._refreshContent();
    } catch (error) {
      if (generation !== this._generation || !this.isConnected) return;
      console.error("Browser Mod: Failed to load Home Assistant's editor", error);
      this._error = "Unable to load the Home Assistant editor.";
    }
  }

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    const oldHass: any = changed.get("hass");
    const entityStateChanged = changed.has("hass") &&
      (!oldHass || oldHass.states?.[this.entity] !== this.hass?.states?.[this.entity]);
    if (changed.has("config") || changed.has("entity") || entityStateChanged) {
      this._refreshContent();
    }
    if (changed.has("_nativeConfig") && this._configEditor && this._nativeConfig) {
      this._configEditor.setConfig(this._nativeConfig);
    }
  }

  private async _refreshContent(): Promise<void> {
    if (!this._editor || !this.hass || !this.config) return;
    const generation = ++this._generation;
    try {
      const input = { ...this.config, type: this.elementType === "badge" ? "entity" : "tile", entity: this.entity };
      const config = this._editor.normalizeConfig?.(input, this.hass) ?? input;
      const data = this._editor.configToData?.(config) ?? config;
      const schema = await this._editor.getSchema(data, this.hass);
      if (generation !== this._generation || !this.isConnected) return;
      const tabs = ("tabs" in schema ? schema.tabs : [{ name: "config", schema: schema.schema }])
        .map((tab) => ({ ...tab, schema: tab.schema.filter((field) => field.name !== "entity") }));
      const actions = this._editor.getActions?.(data, this.hass);
      this._nativeConfig = config;
      this._content = { data, tabs, actions: actions && Object.keys(actions).length ? actions : undefined };
      this._error = "";
    } catch (error) {
      if (generation !== this._generation || !this.isConnected) return;
      console.error("Browser Mod: Failed to configure Home Assistant's editor", error);
      this._error = "Unable to configure the Home Assistant editor.";
    }
  }

  private _configChanged(ev: CustomEvent): void {
    ev.stopPropagation();
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: ev.detail.config } }));
  }

  protected render() {
    if (this._error) return html`<ha-alert alert-type="error">${this._error}</ha-alert>`;
    if (!this._content || !this._editor) return nothing;
    const tabs = this._content.tabs.map((tab) => tab.name);
    if (this._content.actions) tabs.push("extras");
    const activeTab = tabs.includes(this._tab) ? this._tab : tabs[0];
    return html`
      ${tabs.length > 1 ? html`
        <ha-tab-group @wa-tab-show=${(ev: CustomEvent) => { this._tab = ev.detail.name; }}>
          ${tabs.map((tab) => html`<ha-tab-group-tab slot="nav" panel=${tab} .active=${activeTab === tab}>
            ${this.hass?.localize?.(`ui.panel.lovelace.editor.edit_${this.elementType}.tab_${tab}`) || tab}
          </ha-tab-group-tab>`)}
        </ha-tab-group>
      ` : nothing}
      <hui-config-editor
        .hass=${this.hass}
        .editor=${this._editor}
        .content=${this._content}
        .tab=${activeTab}
        .elementType=${this.elementType}
        @config-changed=${this._configChanged}
      ></hui-config-editor>
    `;
  }

  static styles = css`
    ha-tab-group { margin-bottom: 16px; }
    ha-tab-group-tab { flex: 1; }
  `;
}

if (!customElements.get("browser-mod-native-config-editor")) {
  customElements.define("browser-mod-native-config-editor", BrowserModNativeConfigEditor);
}
