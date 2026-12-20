import { css, html, LitElement, nothing, PropertyValues } from "lit";
import { until } from 'lit/directives/until.js';
import { property, state } from "lit/decorators.js";
import structuredClone from "@ungap/structured-clone";
import { BrowserModBadgeEditor } from "./badge-editor";
import { getLovelaceRoot, waitForCardHelpers } from "../../helpers";
import { getSourceConfig, updateHostConfig } from "./host-config";

export class BrowserModBadge extends LitElement {
  @property() hass;
  @state() _config;
  @property({ type: Boolean, reflect: true}) preview = false;
  @property({ type: Boolean, reflect: false }) connectedWhileHidden = true;
  @state() _badgeEntities;

  private _badge : Promise<any>;
  private _sourceConfig;
  private _entitiesResolved: boolean;
  private _privilegedUser: boolean = false;
  private _entitiesUpdateHandler = () => {
    this._badgeEntities = window.browser_mod?.browserEntities || {};
    this._replaceEntities();
  };

  constructor() {
    super();
    this._badge = waitForCardHelpers().then(() => window.loadCardHelpers()).then((ch) => {
      return ch.createBadgeElement({ type: "entity", entity: "sun.sun" });
    });
    this._badge.then((badge) => {
      // Force load of badge editor
      badge.constructor.getConfigElement();
    });
    this._entitiesResolved = false;
  }

  static getConfigElement() {
    return document.createElement("browser-mod-badge-editor");
  }

  static getStubConfig(hass, entities): Record<string, unknown> {
    return { entity: "browser_entities.browserID" };
  }

  private get _registered (): boolean { return window.browser_mod?.registered ?? false; }

  connectedCallback(): void {
    super.connectedCallback();

    this._badgeEntities = window.browser_mod?.browserEntities || {};
    window.browser_mod?.addEventListener("browser-mod-entities-update", this._entitiesUpdateHandler);
    getLovelaceRoot(document).then((lovelace) => {
      const currentUser = window.browser_mod?.user;
      const dashboardPrivilegedUsers = lovelace?.config?.browser_mod?.privileged_users ?? [];
      this._privilegedUser = currentUser?.is_admin || dashboardPrivilegedUsers.includes(currentUser?.name) || false;
      this.requestUpdate();
    });
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.browser_mod?.removeEventListener("browser-mod-entities-update", this._entitiesUpdateHandler);
  }
  
  setConfig(config): void {
    // HA forwards our resolved config back to this element; a recreated preview
    // still needs to accept it as its initial config.
    if (config.browser_mod_badge && this._sourceConfig) return;
    this._sourceConfig = structuredClone(getSourceConfig(config));
    delete this._sourceConfig.type;
    delete this._sourceConfig.browser_mod_badge;
    this._config = structuredClone(this._sourceConfig);
  }

  protected willUpdate(changedProperties: PropertyValues): void {
    super.willUpdate(changedProperties);
    if (changedProperties.has("hass")) {
      if (this._badge) {
        this._badge.then((badge) => badge.hass = this.hass);
      }
    }
    if (changedProperties.has("preview")) {
      if (this._badge) {
        this._badge.then((badge) => badge.preview = this.preview);
      }
    }
    if (changedProperties.has("_config")) {
      this._replaceEntities();
      this._badge.then((badge) => badge.setConfig(this._config));
    }
  }

  private _getEntity(browserEntity: string): string | null {
    if (this._haveEntity(browserEntity)) {
      const entityKey = browserEntity.split(".")[1];
      return entityKey && this._badgeEntities[entityKey].enabled ? this._badgeEntities[entityKey].entity_id : null;
    }
    return null;
  }
  
  private _haveEntity(browserEntity: string): boolean {
    if (!browserEntity || !this._badgeEntities) return false;
    const type = browserEntity.split(".")[1];
    if (!type) return false;
    return Object.keys(this._badgeEntities).some((e) => e === type);
  }

  private _haveEntities(): boolean {
    return this._badgeEntities && Object.keys(this._badgeEntities).length > 0;
  }

  private _replaceEntities(): void {
    if (!this._sourceConfig || !this._haveEntities()) return;
    const configJSON = JSON.stringify(this._sourceConfig);
    const replacedConfigJSON = configJSON.replace(
      /\b(browser_entities\.[\w.-]+)\b/g,
      (match) => {
        return this._getEntity(match) ?? match;
      }
    );
    this._entitiesResolved = !replacedConfigJSON.includes("browser_entities.");
    this._config = JSON.parse(replacedConfigJSON);
    updateHostConfig(this, "hui-badge", "custom:browser-mod-badge", "browser_mod_badge", this._config, this._sourceConfig);
  }

  private _handleErrorClick() {
    window.browser_mod?.service("browser_mod.change_browser_id", {});
  }

  private _computeBadgeError() {
    if (!this._registered) {
      return {severity: "warning", error: "Browser not registered", handleChangeId: true};
    }
    if (!this._haveEntities()) {
      return {severity: "error", error: "Browser entities unavailable", handleChangeId: true};
    }
    if (!this._entitiesResolved) {
      return {severity: "warning", error: "Entity not enabled for this Browser", handleChangeId: false};
    }
    return null;
  }

  render(): unknown {
    if (!this._badge) return nothing;
    const error = this._computeBadgeError();
    if (error) return html`
        <ha-badge
        class=${error.severity}
        .type=${this._privilegedUser && error.handleChangeId ? "button" : ""}
        .hass=${this.hass}
        @click=${this._privilegedUser && error.handleChangeId ? (() => this._handleErrorClick()) : nothing}
        >
          <ha-icon slot="icon" icon="mdi:alert-circle"></ha-icon>
          <div class="content">${error.error}</div>
        </ha-badge>
      `;
    return html`${until(this._badge, html`<span>Loading...</span>`)}`;
  }

  static get styles() {
    return css`
      ha-badge.error {
        --badge-color: var(--ha-color-fill-danger-loud-resting, --error-color);
      }
      ha-badge.warning {
        --badge-color: var(--ha-color-fill-warning-loud-resting, --warning-color);
      }
    `;
  }
}

window.addEventListener("browser-mod-bootstrap", async (ev: Event) => {
  ev.stopPropagation();
  while (!window.browser_mod) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  await window.browser_mod.connectionPromise;

  if (!customElements.get("browser-mod-badge-editor"))  {
    customElements.define("browser-mod-badge-editor", BrowserModBadgeEditor);
  }

  if (!customElements.get("browser-mod-badge")) {
    customElements.define("browser-mod-badge", BrowserModBadge);
    (window as any).customBadges = (window as any).customBadges || [];
    (window as any).customBadges.push({
      type: "browser-mod-badge",
      name: "Browser Mod Badge",
      preview: true,
      description:
        "Provides access to local Browser Mod entities using a badge.",
    });
  }
});
