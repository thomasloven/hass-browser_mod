import { LitElement, html, css } from "lit";
import { property, state } from "lit/decorators.js";

import "./popup-card-editor";
import { getLovelaceRoot, loadHaDialog, waitForCardHelpers } from "../helpers";
import { repeat } from "lit/directives/repeat.js";
import { ifDefined } from 'lit/directives/if-defined.js';
import { icon } from "./types";
import { findPopupCardConfigByEntity } from "./popup-card-helpers";
import { getSearchParam, clearSearchParam } from "./url-helpers";
import structuredClone from "@ungap/structured-clone";

class PopupCard extends LitElement {
  @property() hass;
  @state() _config;
  @property({ type: Boolean, reflect: true}) preview = false;
  @state() _element;

  static getConfigElement() {
    return document.createElement("popup-card-editor");
  }

  static getStubConfig(hass, entities) {
    return {
      title: "Custom popup",
      dismissable: true,
      card: { type: "markdown", content: "This card can be used in browser_mod.popup service or to replace the more-info dialog" },
    };
  }

  setConfig(config) {
    this._config = config;
    (async () => {
      await waitForCardHelpers();
      const ch = await window.loadCardHelpers();
      this._element = await ch.createCardElement(config.card);
      this._element.hass = this.hass;
      this._element.preview = this.preview;
    })();
  }

  updated(changedProperties) {
    super.updated(changedProperties);
    if (changedProperties.has("hass")) {
      if (this._element) {
        this._element.hass = this.hass;
      }
    }
    if (changedProperties.has("preview")) {
      if (this._element) {
        this._element.preview = this.preview;
      }
    }
  }

  getCardSize() {
    return 0;
  }

  render() {
    this.setHidden(!this.preview);
    if (!this.preview) return html``;
    return html` <ha-card>
      <div class="header">
        ${this._config.dismissable
          ? html`
              <ha-icon-button>
                <ha-icon 
                  .icon=${this._config.dismiss_icon || "mdi:close"}
                ></ha-icon>
              </ha-icon-button>
            `
          : ""}
        <div class="main-title">${this._config.title}</div>
        ${this._config.icons
          ? repeat(
              this._config.icons,
              (icon: icon, index) => html`
              <ha-icon-button
                .title=${icon.title ?? ""}
                class=${ifDefined(icon.class)}
              >
                <ha-icon 
                  .icon=${icon.icon ?? ""}
                >
                </ha-icon>
              </ha-icon-button>
            `
            )
          : 
          this._config.icon ?
            html`
              <ha-icon-button
                .title=${this._config.icon_title ?? ""}
                class=${ifDefined(this._config.icon_class)}
              >
                <ha-icon 
                  .icon=${this._config.icon}
                >
                </ha-icon>
              </ha-icon-button>
            ` : "" 
          }
      </div>
      <div class="content">
        ${this._element}
      </div>
      <style>
        :host {
        ${ifDefined(this._config.style)}
        ${this._config.popup_styles?.map((style) => {
          return style.style == "all" ? `${style.styles}` : '';
        })}
      </style>
      ${this._config.right_button !== undefined ||
      this._config.left_button !== undefined
        ? html`
            <footer class="mdc-dialog__actions">
              <span>
                ${this._config.left_button !== undefined
                  ? html`
                      <ha-button
                        variant=${this._config.left_button_variant ?? "brand"}
                        appearance=${this._config.left_button_appearance ?? "plain"}
                      >${this._config.left_button}</ha-button>
                    `
                  : ""}
              </span>
              <span>
                ${this._config.right_button !== undefined
                  ? html`
                      <ha-button
                        variant=${this._config.right_button_variant ?? "brand"}
                        appearance=${this._config.right_button_appearance ?? "plain"}
                      >${this._config.right_button}</ha-button>
                    `
                  : ""}
              </span>
            </footer>
          `
        : ""}
    </ha-card>`;
  }

  private setHidden(hidden: boolean): void {
    if (this.hasAttribute('hidden') !== hidden) {
      this.toggleAttribute('hidden', hidden);
      this.dispatchEvent(
        new Event('card-visibility-changed', {
          bubbles: true,
          composed: true,
        }),
      );
    }
  }

  static get styles() {
    return css`
      ha-card {
        background-color: var(
          --popup-background-color,
          var(--ha-card-background, var(--card-background-color, white))
        );
      }
      .header {
        color: var(--primary-text-color);
        background-color: var(
          --popup-header-background-color,
          var(--popup-background-color, --sidebar-background-color)
        );
        display: var(--layout-horizontal_-_display, flex);
        flex-direction: var(--layout-horizontal_-_flex-direction, row);
        align-items: var(--layout-center_-_align-items);
        padding: 12px;
        font-size: var(--app-toolbar-font-size, 20px);
      }
      ha-icon-button > * {
        display: flex;
      }
      .main-title {
        flex: 1;
        font-size: var(--ha-font-size-xl);
        line-height: var(--ha-line-height-condensed);
        font-weight: var(--ha-font-weight-normal);
        padding: 10px 4px;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .mdc-dialog__actions {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin: 0px;
        padding: 8px 16px 8px 24px;
        border-top: 1px solid var(--divider-color);
      }

      .content {
        padding: 8px 8px 20px 8px;
      }
    `;
  }
}

const POPUP_ENTITY_PARAM = 'popup-more-info-entity-id';

function substituteEntityId(obj: any, entityId: string): any {
  if (typeof obj === 'string') {
    return obj.replace(/more_info\.entityId/g, entityId);
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => substituteEntityId(item, entityId));
  }
  if (obj && typeof obj === 'object') {
    const result = {};
    for (const [key, value] of Object.entries(obj)) {
      result[key] = substituteEntityId(value, entityId);
    }
    return result;
  }
  return obj;
}

window.addEventListener("browser-mod-bootstrap", async (ev: Event) =>  {
  ev.stopPropagation();
  while (!window.browser_mod) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  await window.browser_mod.connectionPromise;

  if (!customElements.get("popup-card"))
    customElements.define("popup-card", PopupCard);

  let rootMutationObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "childList") {
        for (const node of mutation.removedNodes) {
          if (node instanceof Element && node.localName === "hui-root") {
            lovelaceRoot = null;
          }
        }        
        for (const node of mutation.addedNodes) {
          if (node instanceof Element && node.localName === "hui-root") {
            lovelaceRoot = node;
          }
        }  
      }
    }
  });
  let lovelaceRoot = await getLovelaceRoot(document);
  if (rootMutationObserver && lovelaceRoot?.parentNode) {
    rootMutationObserver.observe(lovelaceRoot.parentNode, {
      childList: true,
    });
  }

  // popstate will get fired on window.browser_mod?.service("popup", ...) but as this popstate
  // is not currently cleared there is no way to distinguish this event properly at this time.
  // Hence, setting lovelaceRoot on all popstate which captures, for example, UI back from History Panel.
  // Requesting animation frame to ensure that the DOM has updated with the new hui-root or null if 
  // it has changed before we attempt to get it.
  ['popstate','location-changed'].forEach(event => 
    window.addEventListener(event, async (ev) => {
      window.requestAnimationFrame(async () => {
        lovelaceRoot = await getLovelaceRoot(document);
      });
    })
  );

  window.addEventListener("hass-more-info", (ev: CustomEvent) => {
    if (  ev.detail?.ignore_popup_card ||
          (ev.detail?.view && ev.detail?.view !== "info") ||
          (!ev.detail?.entityId && !ev.detail?.target) || 
          !lovelaceRoot
        ) return;
    const entityId = ev.detail?.entityId;
    let cardConfig = findPopupCardConfigByEntity(lovelaceRoot, entityId);
    if (cardConfig) {
      ev.stopPropagation();
      ev.preventDefault();
      if (entityId) {
        cardConfig = substituteEntityId(structuredClone(cardConfig), entityId);
      }
      let properties = { ...cardConfig }
      delete properties.card;
      window.browser_mod?.service("popup", {
        content: cardConfig.card,
        ...properties,
      });
    }
  }, { capture: true });

  // Check for popup-more-info-entity-id URL parameter
  // Note: The parameter is cleared immediately after reading to ensure this logic
  // only executes once, even if the browser-mod-bootstrap event fires multiple times
  const entityId = getSearchParam(POPUP_ENTITY_PARAM);
  if (entityId) {
    // Clear the search parameter from the URL
    clearSearchParam(POPUP_ENTITY_PARAM);
    
    // Wait for an animation frame then fire hass-more-info event
    requestAnimationFrame(() => {
      window.dispatchEvent(new CustomEvent('hass-more-info', {
        detail: { entityId }
      }));
    });
  }

  await loadHaDialog();
});
