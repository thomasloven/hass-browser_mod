import { LitElement, html, css } from "lit";
import { property } from "lit/decorators.js";
import { loadConfigDashboard, loadHaForm } from "../helpers";

import "./browser-settings-card";

import pjson from "../../package.json";
import { BrowserModRegisteredBrowsersCard } from "./browser-settings-card";

const bmWindow = window as any;

loadConfigDashboard().then(() => {
  // The settings dashboard does not necessarily load ha-form on a fresh page.
  loadHaForm().catch((error) => console.error("Browser Mod: Failed to load ha-form", error));
  class BrowserModBrowserPanel extends LitElement {
    @property() hass;
    @property() narrow;
    @property() connection;

    firstUpdated() {
      window.addEventListener("browser-mod-config-update", () =>
        this.requestUpdate()
      );
    }

    render() {
      if (!window.browser_mod) return html``;
      return html`
        <ha-top-app-bar-fixed>
          <div slot="title">Browser Mod Settings</div>
          <div slot="actionItems">
            (${pjson.version})
            <a
              href="https://github.com/thomasloven/hass-browser_mod/blob/master/README.md"
              target="_blank"
              rel="noopener noreferrer"
            >
              <ha-icon class="icon" .icon=${"mdi:help-circle"}></ha-icon>
            </a>
          </div>
          <div class="content ha-scrollbar">
            <ha-config-section .narrow=${this.narrow} full-width>
              <browser-mod-browser-settings-card
                .hass=${this.hass}
                .narrow=${this.narrow}
              ></browser-mod-browser-settings-card>
            </ha-config-section>
          </div>
        </ha-top-app-bar-fixed>
      `;
    }

    static get styles() {
      return [
        ...((customElements.get("ha-config-dashboard") as any)?.styles ?? []),
        css`
          :host {
            --app-header-background-color: var(--sidebar-background-color);
            --app-header-text-color: var(--sidebar-text-color);
            --app-header-border-bottom: 1px solid var(--divider-color);
            --ha-card-border-radius: var(--ha-config-card-border-radius, 8px);
          }
          ha-config-section {
            padding: 16px 0;
            direction: ltr;
          }
          a {
            color: var(--primary-text-color);
            text-decoration: none;
          }
        `,
      ];
    }
  }

  if (!customElements.get("browser-mod-browser-panel"))
    customElements.define("browser-mod-browser-panel", BrowserModBrowserPanel);
  if (!customElements.get("browser-mod-browser-settings-card"))
    customElements.define("browser-mod-browser-settings-card", BrowserModRegisteredBrowsersCard);
});
