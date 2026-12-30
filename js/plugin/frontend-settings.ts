import { await_element, waitRepeat, runOnce, selectTree, debounce, frontendSettingsAdaptiveDialogStyle } from "../helpers";
import { OverlayIcon } from "./overlay-icon"

const NO_SIDEBAR_EDIT_MODE_PROMPT_STORAGE_KEY = "browser_mod-no-sidebar-edit-mode-prompt";
const SIDEBAR_EDIT_MODE_PROMPT_SCHEMA = [ 
  {
    label: "Browser Mod is installed. Edit sidebar settings with Browser Mod (recommended) or Continue to use the built-in editor.",
    type: "constant"
  },
  {
    name: "ignore_sidebar_edit_mode_prompt",
    label: "Do not show this prompt again",
    default: false,
    selector: { boolean: {} },
  }
]

export const AutoSettingsMixin = (SuperClass) => {
  class AutoSettingsMixinClass extends SuperClass {
    _faviconTemplateSubscription;
    _titleTemplateSubscription;
    _sidebarTitleSubscription;
    // flag to remove legacy Sidebar Settings that hass leaves after migration to user profile
    _removeLegacySidebarSettings: Boolean = false;
    __currentTitle = undefined;
    _overlayIcon: OverlayIcon = undefined;
    _overlayIconSetupPromise: Promise<void> = undefined;
    private _sidebarUpdateGeneration = 0;

    @runOnce()
    async runHideHeader() {
      while (!(await this._hideHeader()))
        await new Promise((r) => setTimeout(r, 500));
    }

    @runOnce(true)
    async runUpdateTitle() {
      await waitRepeat(() => this._updateTitle(), 3, 500);
    }

    @runOnce(true)
    async updateOverlayIcon() {
      this._updateOverlayIcon();
    }

    constructor() {
      super();

      // When navigating we need to wait for the new page to load before running updates hence the setTimeout.  
      // location-changed is fired on navigate but before the new page is loaded, 
      // and popstate is fired on back/forward navigation but also before the new page is loaded.
      const runUpdatesOnNavigate = () => {
        setTimeout(() => {
          runUpdates();
        }, 0);
      }

      const runUpdates = async () => {
          this.runUpdateTitle();
          this.runHideHeader();
          this.updateOverlayIcon();
      };

      const searchParams = new URLSearchParams(window.location.search);
      if (searchParams.has("disableBrowserModFrontendSettings")) {
        console.info("%cBROWSER_MOD FRONTEND SETTINGS DISABLED", 
          "color: black; background: yellow; font-weight: bold");
        return;
      }

      this.updateSidebarPanelsDebounced = debounce(this._updateSidebarPanels.bind(this), 1000);

      this._auto_settings_setup();
      this.addEventListener("browser-mod-config-update", () => {
        this._auto_settings_setup();
        runUpdates();
      });
      
      this.addEventListener("browser-mod-user-ready", () => {
        this._auto_settings_setup();
        runUpdates();
      });

      this.addEventListener("browser-mod-entities-update", () => {
        this._auto_settings_setup();
        runUpdates();
      });

      window.addEventListener("location-changed", runUpdatesOnNavigate);
      window.addEventListener("popstate", runUpdatesOnNavigate);

      this.addEventListener("browser-mod-user-ready", () => {
          this.entitiesReady().then(() => {
              this._runDefaultAction()
          }).catch((err) => {
            console.warn(`Browser Mod: ${err}. Timeout waiting for browser entities to be ready. Default action not run.`);
          });
        }, 
        {once: true}
      );
      this._watchEditSidebar();
      this._watchProfileDashboardRow();
    }

    async _auto_settings_setup() {
      await this.connectionPromise;

      const settings = this.settings;

      // Sidebar panel order and hiding
      if (settings.sidebarPanelOrder) {
        localStorage.setItem("sidebarPanelOrder", settings.sidebarPanelOrder);
      } else if (this._removeLegacySidebarSettings) {
        localStorage.removeItem("sidebarPanelOrder");
      }
      if (settings.sidebarHiddenPanels) {
        localStorage.setItem(
          "sidebarHiddenPanels",
          settings.sidebarHiddenPanels
        );
      } else if (this._removeLegacySidebarSettings){
        localStorage.removeItem("sidebarHiddenPanels");
      }

      this.updateSidebarPanelsDebounced();

      // Default panel
      // Keep localStorage defaultPanel in sync with Browser Mod setting.
      // This provides fallback when server-side injection does not resolve, and
      // removes Browser Mod override when defaultPanel is unset.
      const defaultPanel = this.settings.defaultPanel;

      // isDefaultPanelManaged is set by default-dashboard plugin to indicate that it is managing the default panel.
      // If default-dashboard plugin is installed setting here will cause default-panel to reset and reload
      // This causes an endless reload loop so only set defaultPanel if default-dashboard plugin is not installed
      // otherwise raise repair issue in Home Assistant so user can decide what to do about it.
      if (localStorage.getItem("isDefaultPanelManaged") !== "true") {
        if (defaultPanel) {
          localStorage.setItem("defaultPanel", `"${defaultPanel}"`);
        } else {
          localStorage.removeItem("defaultPanel");
        }
        this.connection.sendMessage({
          type: "browser_mod/delete_issue",
          issue_id: "default_dashboard_plugin_conflict",
        });
      } else {
        this.connection.sendMessage({
          type: "browser_mod/create_issue",
          issue_id: "default_dashboard_plugin_conflict",
          severity: "warning",
          learn_more_url: "https://github.com/thomasloven/hass-browser_mod#how-do-i-cleanup-after-removing-default-dashboard-plugin",
        });
      }

      // Kiosk Mode built into Home Assistant since 2026.1
      if (settings.kioskMode === true) {
        window.dispatchEvent(
          new CustomEvent("hass-kiosk-mode", {
            detail: {
              enable: true,
            }
          })
        );
      }

      // Hide sidebar
      if (settings.hideSidebar === true) {
        // Set sidebar to always hidden
        // _hideHeader routine will remove sidebar the menu button
        selectTree(
          document.body,
          "home-assistant"
        ).then((el) => {
          el.updateComplete.then(() => {
            el.dispatchEvent(
              new CustomEvent("hass-dock-sidebar", {
                detail: {
                  dock: "always_hidden",
                }
              })
            )
          })
        });
      }

      // Sidebar title
      if (settings.sidebarTitle !== undefined && typeof settings.sidebarTitle === "string" && settings.sidebarTitle !== "" && settings.sidebarTitle !== '{}') {
        (async () => {
          if (this._sidebarTitleSubscription) {
            this._sidebarTitleSubscription();
          }
          this._sidebarTitleSubscription = undefined;
          this._sidebarTitleSubscription =
            await this.connection.subscribeMessage(this._updateSidebarTitle, {
              type: "render_template",
              template: settings.sidebarTitle,
              variables: { browser_id: this.browserID, browser_entities: this.browserEntities },
            });
        })();
      } else if (this._sidebarTitleSubscription) {
        this._sidebarTitleSubscription();
        this._sidebarTitleSubscription = undefined;
      }

      // Hide header

      // Favicon template
      if (settings.faviconTemplate !== undefined && typeof settings.faviconTemplate === "string" && settings.faviconTemplate !== "" && settings.faviconTemplate !== '{}') {
        (async () => {
          if (this._faviconTemplateSubscription) {
            this._faviconTemplateSubscription();
          }
          this._faviconTemplateSubscription = undefined;
          this._faviconTemplateSubscription =
            await this.connection.subscribeMessage(this._updateFavicon, {
              type: "render_template",
              template: settings.faviconTemplate,
              variables: { browser_id: this.browserID, browser_entities: this.browserEntities },
            });
        })();
      } else if (this._faviconTemplateSubscription) {
        this._faviconTemplateSubscription();
        this._faviconTemplateSubscription = undefined;
      }

      // Title template
      if (settings.titleTemplate !== undefined && typeof settings.titleTemplate === "string" && settings.titleTemplate !== "" && settings.titleTemplate !== '{}') {
        (async () => {
          if (this._titleTemplateSubscription) {
            this._titleTemplateSubscription();
          }
          this._titleTemplateSubscription = undefined;
          this._titleTemplateSubscription =
            await this.connection.subscribeMessage(
              this._updateTitle.bind(this),
              {
                type: "render_template",
                template: settings.titleTemplate,
                variables: { browser_id: this.browserID, browser_entities: this.browserEntities },
              }
            );
        })();
      } else if (this._titleTemplateSubscription) {
        this._titleTemplateSubscription();
        this._titleTemplateSubscription = undefined;
      }

      // OverlayIcon
      this._setupOverlayIcon();
    }

    async _updateSidebarTitle({ result }) {
      let sidebar = undefined;
      let cnt = 0;
      while (!sidebar && cnt++ < 5) {
        sidebar = await selectTree(
          document.body,
          "home-assistant $ home-assistant-main $ ha-drawer ha-sidebar"
        );
        if (!sidebar) await new Promise((r) => setTimeout(r, 500));
      }
      if (sidebar) {
        sidebar.setAttribute("sidebar-title", result);
        // Force a sidebar update as a change in sidebarTitle won't force ha-sidebar shouldUpdate
        sidebar.requestUpdate?.("narrow");
      }
    }

    get _currentFavicon() {
      const link: any = document.head.querySelector("link[rel~='icon']");
      return link?.href;
    }

    _updateFavicon({ result }) {
      const link: any = document.head.querySelector("link[rel~='icon']");
      link.href = result;
    }

    get _currentTitle() {
      return this.__currentTitle;
    }

    _updateTitle(data = undefined) {
      if (data) this.__currentTitle = data.result;
      if (this.__currentTitle) document.title = this.__currentTitle;
    }

    async _hideHeader() {
      if (
        this.settings.hideHeader !== true &&
        this.settings.hideSidebar !== true
      )
        return true;
      const rootEl = await selectTree(
        document.body,
        "home-assistant $ home-assistant-main $ ha-drawer partial-panel-resolver"
      );
      if (!rootEl) return false;

      let header = await selectTree(
        rootEl,
        "ha-panel-lovelace$hui-root$.header"
      );

      if (!header) {
        let steps = 0;
        let el = rootEl;
        // header is either div.header when as dashboard or header element when as panel 
        // either can be in shadow DOM of multiple elements, so loop through them up to 10 levels deep (including shadow Roots) to find it
        while (el && (!el.querySelector(".header") && !el.shadowRoot?.querySelector(".header") && !el.shadowRoot?.querySelector("header")) && steps++ < 10) {
          await await_element(el, true);
          el = el.shadowRoot ? el.shadowRoot.firstElementChild : el.firstElementChild;
          // uix or card-mod can add their style element so skip to next sibling
          if (el && el.localName && ["uix-node", "card-mod"].includes(el.localName)) {
            el = el.nextElementSibling;
          }
        }
        // bail if we can't find header after going through 10 levels of shadow DOM 
        if (!el?.querySelector(".header") && !el?.shadowRoot?.querySelector(".header") && !el?.shadowRoot?.querySelector("header")) return false;

        // header will be div.header or header element in shadow DOM
        header = el.querySelector(".header") || el.shadowRoot?.querySelector(".header") || el.shadowRoot?.querySelector("header");
      }

      if (header && this.settings.hideHeader === true) {
        rootEl.style.setProperty("--header-height", "0px");
        header.style.setProperty("display", "none");
        return true;
      } else if (this.settings.hideSidebar === true) {
        const styleId = "browser-mod-hide-sidebar-menu-button";
        if (!header.querySelector(`#${styleId}`)) {
          const hideMenuButtonStyle = document.createElement("style");
          hideMenuButtonStyle.id = styleId;
          hideMenuButtonStyle.textContent = `
            ha-menu-button,
            slot[name="navigationIcon"]::slotted(ha-menu-button) {
              display: none;
            }
          `;
          header.append(hideMenuButtonStyle);
        }
        return true;
      }
      return false;
    }

    _runDefaultAction() {
      if (this.settings.defaultAction) {
        var action_action = this.settings.defaultAction;
        if (!Array.isArray(action_action)) {
          action_action = [action_action];
        }
        action_action.forEach(async (actionItem) => {
          var { action, service, target, data } = actionItem;
          service = (action === undefined || action === "call-service") ? service : action;
          this._service_action({
            service,
            target,
            data: data,
          });
        })
      }
    }

    _runOverlayIconAction(action) {
      if (action) {
        var action_action = action;
        if (!Array.isArray(action_action)) {
          action_action = [action_action];
        }
        action_action.forEach(async (actionItem) => {
          var { action, service, target, data } = actionItem;
          service = (action === undefined || action === "call-service") ? service : action;
          this._service_action({
            service,
            target,
            data: data,
          });
        })
      }    
    }
    
    async _setupOverlayIcon() {
      if (this.settings.overlayIcon) {
        if (!this._overlayIcon) {
          if (!this._overlayIconSetupPromise) {
            this._overlayIconSetupPromise = Promise.all([
              customElements.whenDefined("browser-mod-overlay-icon"),
              customElements.whenDefined("ha-icon-button"),
              customElements.whenDefined("ha-icon"),
            ]).then(() => {
              this._overlayIcon = document.createElement("browser-mod-overlay-icon") as OverlayIcon;
              this._overlayIcon.actionCallbackFunction = this._runOverlayIconAction.bind(this);
              this._overlayIcon.settings = this.settings.overlayIcon;
              document.body.append(this._overlayIcon);
              this._updateOverlayIcon();
            });
          }
        } else {
          this._overlayIcon.settings = this.settings.overlayIcon;
          this._updateOverlayIcon();
        }
      } else {
        this._overlayIcon?.remove();
        this._overlayIcon = undefined;
        this._overlayIconSetupPromise = undefined;
      }
    }

    async _updateOverlayIcon() {
      if (this.settings.overlayIcon && this._overlayIcon) {
        this._overlayIcon.settings = this.settings.overlayIcon;
        const firstPathPart = window.location.pathname?.split('/')?.[1];
        if (firstPathPart)
          if (this.settings.overlayIcon.panels?.includes(firstPathPart)) {
            this._overlayIcon.show = true;
          } else {
            this._overlayIcon.show = false;
          }
      }
    }

    async _watchEditSidebar() {
      let sidebar = undefined;
      let cnt = 0;
      while (!sidebar && cnt++ < 10) {
        sidebar = await selectTree(
          document.body,
          "home-assistant $ home-assistant-main $ ha-drawer ha-sidebar"
        );
        if (!sidebar) await new Promise((r) => setTimeout(r, 1000));
      }
      // Home Assistant 2025.6 removed editMode from sidebar
      // so this is the best check to see if sidebar settings dialog is available
      if (sidebar && sidebar.editMode === undefined) {
        // both Sidebar and Profile edit can fire show-dialog for dialog-edit-sidebar
        // so listen on hass main
        const main = await selectTree(
          document.body,
          "home-assistant $ home-assistant-main"
        )
        if (main) {
          main.addEventListener("show-dialog", (ev: any) => {
            if (ev.detail?.dialogTag === "dialog-edit-sidebar") {
              if (
                ev.detail?.browser_mod_continue ||
                localStorage.getItem(NO_SIDEBAR_EDIT_MODE_PROMPT_STORAGE_KEY) === "true"
              ) return;
              ev.stopPropagation();
              if (this.hass.user?.is_admin || !this.registered) {
                const evShowDialog = new CustomEvent("show-dialog", { bubbles: true, composed: true, detail: { browser_mod_continue: true, ...ev.detail } })
                window.browser_mod?.showPopup(
                  {
                    title: 'Edit sidebar',
                    adaptive: true,
                    content: SIDEBAR_EDIT_MODE_PROMPT_SCHEMA,
                    right_button: "Continue",
                    right_button_action: (data) => { 
                      localStorage.setItem(NO_SIDEBAR_EDIT_MODE_PROMPT_STORAGE_KEY, data.ignore_sidebar_edit_mode_prompt ? "true" : "false");
                      main.dispatchEvent(evShowDialog) 
                    },
                    right_button_variant: "brand",
                    right_button_appearance: "plain",
                    right_button_icon: "mdi:chevron-right",
                    left_button: "Edit with Browser Mod",
                    left_button_action: (data) => { 
                      localStorage.setItem(NO_SIDEBAR_EDIT_MODE_PROMPT_STORAGE_KEY, data.ignore_sidebar_edit_mode_prompt ? "true" : "false");
                      this.browser_navigate('/browser-mod-config') 
                    },
                    left_button_variant: "brand",
                    left_button_appearance: "accent",
                    popup_styles: [ { style: "all", styles: `${frontendSettingsAdaptiveDialogStyle} ha-dialog { position: fixed; z-index: 999; }` } ]// Need to be above open drawer sidebar
                  }
                )
              } else {
                const service = "browser_mod.notification";
                const message = "Sidebar settings are managed by owner/admin using Browser Mod integration."
                const duration = 5000;
                const dismissable = true;
                this.service(service, { message, duration, dismissable });
              }
            }
          });
        }
        // flag to remove legacy sidebar settings which hass may have left over
        this._removeLegacySidebarSettings = true;
        this._auto_settings_setup();
      }
    }

    async _watchProfileDashboardRow() {
      const NOTICE_ID = "browser-mod-dashboard-notice";

      const applyProfileOverride = async () => {
        if (!window.location.pathname.startsWith("/profile/preferences")) return;

        // Suppress the HA profile row whenever Browser Mod has any defaultPanel
        // setting (global/browser/user), because BM now owns effective default
        // dashboard selection and global has highest priority.
        const hasManagedDefaultPanel =
          (this.global_settings?.defaultPanel != null &&
            this.global_settings?.defaultPanel !== "") ||
          (this.user_settings?.defaultPanel != null &&
            this.user_settings?.defaultPanel !== "") ||
          (this.browser_settings?.defaultPanel != null &&
            this.browser_settings?.defaultPanel !== "");

        // Try to find ha-pick-dashboard-row.  The path covers both the
        // flat (older HA) and tabbed (newer HA) profile page structures.
        // selectTree returns null on timeout instead of throwing.
        let dashboardRow = undefined;
        let cnt = 0;
        while (!dashboardRow && cnt++ < 10) {
          dashboardRow = await selectTree(
            document.body,
            "home-assistant $ home-assistant-main $ ha-drawer partial-panel-resolver ha-panel-profile ha-profile-section-preferences $ ha-pick-dashboard-row"
          );
          if (!dashboardRow) await new Promise((r) => setTimeout(r, 1000));
        }

        if (!dashboardRow) return;

        dashboardRow.updateComplete.then(() => {
          const settingsRow = dashboardRow.shadowRoot?.querySelector("ha-settings-row");
          if (settingsRow) {
            const pickText = settingsRow.querySelector(`[slot="description"]:not(.${NOTICE_ID})`);
            const dashboardSelect = settingsRow.querySelector("ha-select");
            let noticeText = settingsRow.querySelector(`[slot="description"].${NOTICE_ID}`);
            if (!noticeText) {
              noticeText = document.createElement("span");
              noticeText.classList.add(NOTICE_ID);
              noticeText.slot = "description";
              noticeText.textContent = "Default dashboard for this Browser is managed by Browser Mod.";
              settingsRow.appendChild(noticeText);
            }
            if (this.settings.defaultPanel) {
              if (pickText) pickText.style.display = "none";
              if (noticeText) noticeText.style.display = "";
              if (dashboardSelect) dashboardSelect.disabled = true;
            } else {
              if (pickText) pickText.style.display = "";
              if (noticeText) noticeText.style.display = "none";
              if (dashboardSelect) dashboardSelect.disabled = false;
            }
          }
        });
      };
      this.addEventListener("browser-mod-config-update", applyProfileOverride);
      this.addEventListener("browser-mod-user-ready", applyProfileOverride);
      window.addEventListener("location-changed", applyProfileOverride);
      window.addEventListener("popstate", applyProfileOverride);
      applyProfileOverride();
    }

    async _updateSidebarPanels() {
      const generation = ++this._sidebarUpdateGeneration;
      const sidebar = await selectTree(
        document.body,
        "home-assistant $ home-assistant-main $ ha-drawer ha-sidebar"
      );
      if (!sidebar || generation !== this._sidebarUpdateGeneration) return;

      try {
        // HA gives synced user settings precedence over legacy local settings.
        const userData = await this.connection.sendMessagePromise({ type: "frontend/get_user_data", key: "sidebar" });
        if (generation !== this._sidebarUpdateGeneration) return;
        const readLocalSetting = (key: string) => {
          try {
            const value = JSON.parse(localStorage.getItem(key) || "[]");
            return Array.isArray(value) ? value : [];
          } catch {
            return [];
          }
        };
        sidebar._panelOrder = userData?.value?.panelOrder ?? readLocalSetting("sidebarPanelOrder");
        sidebar._hiddenPanels = userData?.value?.hiddenPanels ?? readLocalSetting("sidebarHiddenPanels");
      } catch (error) {
        console.warn("Browser Mod: Failed to refresh sidebar settings", error);
      }
    }

    getSetting(key) {
      const retval = { global: undefined, browser: {}, user: {} };
      if (!this._data) return retval;
      retval.global = this._data.settings?.[key];
      for (const [k, v] of Object.entries(this._data.browsers ?? {})) {
        if ((v as any).settings?.[key] != null)
          retval.browser[k] = (v as any).settings[key];
      }
      for (const [k, v] of Object.entries(this._data.user_settings ?? {})) {
        if (v[key] != null) retval.user[k] = v[key];
      }
      return retval;
    }

    setSetting(type, target, settings) {
      if (type === "global") {
        for (const [key, value] of Object.entries(settings))
          this.connection.sendMessage({
            type: "browser_mod/settings",
            key,
            value,
          });
      } else if (type === "browser") {
        const browser = this._data.browsers[target];
        const newsettings = { ...browser.settings, ...settings };
        this.connection.sendMessage({
          type: "browser_mod/register",
          browserID: target,
          data: {
            ...browser,
            settings: newsettings,
          },
        });
      } else if (type === "user") {
        const user = target;
        for (const [key, value] of Object.entries(settings))
          this.connection.sendMessage({
            type: "browser_mod/settings",
            user,
            key,
            value,
          });
      }
    }
  }
  return AutoSettingsMixinClass;
};

window.addEventListener("browser-mod-bootstrap", async (ev: Event) => {
  ev.stopPropagation();
  while (!window.browser_mod) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  await window.browser_mod.connectionPromise;

  if (!customElements.get("browser-mod-overlay-icon"))
    customElements.define("browser-mod-overlay-icon", OverlayIcon);
});
