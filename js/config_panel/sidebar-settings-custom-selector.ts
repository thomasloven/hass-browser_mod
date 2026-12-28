import { LitElement } from "lit";
import { selectTree, provideHass, hass_base_el, frontendSettingsAdaptiveDialogStyle } from "../helpers";

export class SidebarSettingsCustomSelector {
  _element: LitElement;
  _dialogAvailable: boolean;
  _dialogEditSidebar: any;
  _type: string;
  _target: string;
  _allUsers: Array<any>;

  // No single user's default applies to browser or global sidebar settings.
  // Mask it only on this dialog; HA resolves the actual default at display time.
  prepareDialog(dialog: any) {
    for (const property of ["hass", "_config"]) {
      let source = dialog[property];
      const mask = (value) => value && ({
        ...value,
        // Panel URL paths cannot contain a slash. A non-empty value prevents
        // fallback to the system or browser default.
        userData: { ...value.userData, default_panel: "__browser_mod_no_default__/" },
      });
      let masked = mask(source);
      Object.defineProperty(dialog, property, {
        configurable: true,
        get: () => masked,
        set: (value) => {
          if (value === source) return;
          const oldValue = masked;
          source = value;
          masked = mask(value);
          dialog.requestUpdate(property, oldValue);
        },
      });
    }
    // Keep the selected Browser Mod settings when the native dialog opens.
    if (dialog._getData) dialog._getData = async () => {};
  }
  
  constructor(element) {
    this._element = element;
    if (customElements.get("dialog-edit-sidebar")) {
        this._dialogAvailable = true;
        return;
    }
    this._dialogAvailable = false;
    selectTree(
      document.body,
      "home-assistant $ home-assistant-main $ ha-drawer ha-sidebar"
    ).then((sidebar) => {
      // Home Assistant 2025.6 removed editMode from sidebar
      // so this is the best check to see if sidebar settings dialog is available
      if (sidebar && sidebar.editMode === undefined) {
        const menu = sidebar.shadowRoot.querySelector("div.menu");
        if (menu) {
          // Simulate hold press on the menu to open the sidebar settings dialog.
          // Listen once and stop propagation of the show-dialog event
          // so the dialogImport can be called to make <dialog-edit-sidebar> available
          // An event method would be nice HA Team!
          sidebar.addEventListener("show-dialog", (ev) => {
            if (ev.detail?.dialogTag === "dialog-edit-sidebar") {
              ev.stopPropagation();
              ev.detail?.dialogImport?.();
            }
          }, {once: true});
          menu.dispatchEvent(new CustomEvent("action", { detail: { action: "hold" } }));
        }
      }
    });
    customElements.whenDefined("dialog-edit-sidebar").then(async () => {
      this._dialogAvailable = true;
      await this._element.updateComplete.then(() => this._element.requestUpdate());
    });
  }
    
  get dialogAvailable() {
    return this._dialogAvailable;
  }

  get order() {
    const sidebarPanelOrder = window.browser_mod?.getSetting?.('sidebarPanelOrder');
    const order =
      (this._type === "global" ? sidebarPanelOrder.global || '[]' : sidebarPanelOrder[this._type][this._target] || '[]'); 
    return order;
  }

  get hidden() {
    const sidebarHiddenPanels = window.browser_mod?.getSetting?.('sidebarHiddenPanels');
    const hidden =
      (this._type === "global" ? sidebarHiddenPanels.global || '[]': sidebarHiddenPanels[this._type][this._target] || '[]'); 
    return hidden;
  }   

  async setupDialog() {
    if (!this._dialogAvailable) return;
    this._dialogEditSidebar = document.createElement("dialog-edit-sidebar");
    this.prepareDialog(this._dialogEditSidebar);
    const base = await hass_base_el();
    if (base && this._dialogEditSidebar) {
      await provideHass(this._dialogEditSidebar);
      this._dialogEditSidebar._order = JSON.parse(this.order);
      this._dialogEditSidebar._hidden = JSON.parse(this.hidden);
      this._dialogEditSidebar._initDirtyTracking?.(
        { type: "deep" },
        { order: this._dialogEditSidebar._order, hidden: this._dialogEditSidebar._hidden }
      );
      base.shadowRoot.appendChild(this._dialogEditSidebar);
      this._dialogEditSidebar._open = true;
      this._dialogEditSidebar.focus();
      window.addEventListener("popstate", async (ev) => {
        const sidebarSettingsCustomSelectorState = ev.state?.sidebarSettingsCustomSelector;
        if (sidebarSettingsCustomSelectorState) {
          if (!sidebarSettingsCustomSelectorState.open) {
            if (this._dialogEditSidebar?._open)
              await this._dialogEditSidebar.closeDialog();
          }
        }
      });
      if (history.state?.sidebarSettingsCustomSelector === undefined) {
        history.replaceState(
          {
            sidebarSettingsCustomSelector: {
              open: false,
            },
          },
          ""
        );
      }
      history.pushState(
        {
          sidebarSettingsCustomSelector: {
            open: true,
          },
        },
        ""
      );
      this._dialogEditSidebar.addEventListener("dialog-closed", (ev) => {
        if (ev.detail?.dialog == "dialog-edit-sidebar" && this._dialogEditSidebar) {
          this._dialogEditSidebar.remove();
          this._dialogEditSidebar = undefined;
        }
      });
    }
  }

  async customiseDialog() {
    if (!this._dialogEditSidebar) return;
    let haDialog;
    let cnt = 0;
    while (!haDialog && cnt++ < 5) {
      haDialog = this._dialogEditSidebar.shadowRoot.querySelector("ha-dialog");
      if (!haDialog) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    await haDialog?.updateComplete;
    const dialogHeader = await selectTree(
      this._dialogEditSidebar.shadowRoot,
      "ha-dialog $ ha-dialog-header",
    );
    if (dialogHeader) {
      const styleEl = document.createElement("style");
      dialogHeader.append(styleEl);
      const typeText = (this._type === "global") ? "Global" : this._type.charAt(0).toUpperCase() + this._type.slice(1) + " - ";
      let targetText = "";
      if (this._type === "user") {
        for (const user of this._allUsers) {
          if (user.id === this._target) {
            targetText = user.name;
            break;
          }
        }
      } else {
        targetText = this._target ?? "";
      }
      // Hide subtitle message about sync
      // Append Browser Mod details using ::after CSS styling
      // Hide action items button which allows set to defaults
      styleEl.innerHTML = `
        slot[name="headerActionItems"] {
          display: none;
        }
        span[slot="subtitle"] {
          display: none;
        }
        .title::after {
          content: "- ${typeText}${targetText}";
        }
      `;
    }
  }

  async setupSaveHandler() {
    if (!this._dialogEditSidebar) return;
    let haDialog;
    let cnt = 0;
    while (!haDialog && cnt++ < 5) {
      haDialog = this._dialogEditSidebar.shadowRoot.querySelector("ha-dialog");
      if (!haDialog) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    await haDialog?.updateComplete;
    const haButtonSave = this._dialogEditSidebar.shadowRoot.querySelector(
        'ha-dialog > ha-dialog-footer > ha-button[slot="primaryAction"]');   
    if (haButtonSave) {
      const buttonSave = haButtonSave.shadowRoot.querySelector("button");
      if (buttonSave) {
        buttonSave.addEventListener("click", (ev) => {
          ev.stopImmediatePropagation();
          ev.stopPropagation();
          ev.preventDefault();
          this._dialogEditSidebar.dispatchEvent(new CustomEvent("sidebar-settings-save"));
        });
      }
    } 
  }

  async saveSettings() {
    if (!this._dialogEditSidebar) return;

    const order = this._dialogEditSidebar._order;
    const hidden = this._dialogEditSidebar._hidden;

    window.browser_mod.setSetting(this._type, this._target, {
        sidebarHiddenPanels: JSON.stringify(hidden),
        sidebarPanelOrder: JSON.stringify(order),
    });

    this._dialogEditSidebar.closeDialog();
  }

  async changeSetting(type, target, allUsers) {
    if (!this.dialogAvailable) {
      window.browser_mod?.showPopup?.(
        { 
          title: "ERROR!",
          adaptive: true,
          content: "Sidebar settings dialog unavailable.",
          right_button: "OK",
          popup_styles: [ { style: "all", styles: frontendSettingsAdaptiveDialogStyle } ],
        }
      );
      return;
    }
    this._type = type;
    this._target = target;
    this._allUsers = allUsers;

    await this.setupDialog();
    await this.customiseDialog();
    await this.setupSaveHandler();
    this._dialogEditSidebar.addEventListener("sidebar-settings-save", async () => {
        this.saveSettings();
    });
  }
}
