import { LitElement, html, css, PropertyValues } from "lit";
import { property, query, state } from "lit/decorators.js";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { repeat } from "lit/directives/repeat.js";
import {ifDefined} from 'lit/directives/if-defined.js';
import {
  ensureArray,
  provideHass,
  BROWSER_MOD_CLOSE_ANCHOR,
} from "../helpers";
import { loadHaForm, waitForCardHelpers } from "../helpers";
import { ObjectSelectorMonitor } from "../object-selector-monitor";
import { icon, LovelaceCard, LovelaceCardConfig } from "./types";
import { BrowserModPopupParams } from "./popups";
import structuredClone from "@ungap/structured-clone";

interface HuiPopupCard extends HTMLElement {
  hass: any;
  config: LovelaceCardConfig;
  preview: boolean;
  load(): void;
  _element?: LovelaceCard & { updateComplete?: Promise<unknown> };
}

export class BrowserModPopup extends LitElement {
  @state() open = false;
  @property({ attribute: false }) public hass;
  @property() content;
  @property() title;
  @property({ reflect: true }) actions;
  @property({ reflect: true }) card;
  @property() adaptive;
  @property() adaptive_allow_mode_change;
  @property() adaptive_force_bottom_sheet;
  @property() right_button;
  @property() right_button_variant;
  @property() right_button_appearance;
  @property() right_button_close;
  @property() left_button;
  @property() left_button_variant;
  @property() left_button_appearance;
  @property() left_button_close;
  @property() dismissable;
  @property({ type: Array}) icons: icon[];
  @property() tag;
  @property() dismiss_icon;
  @property({ reflect: true }) timeout_hide_progress;
  @property() _style;
  @property() _formDataValid;
  @property({type: Array}) _styleAttributes: boolean [];
  @query("ha-dialog,ha-adaptive-dialog", false) dialog: any;
  _autoclose;
  _autocloseListener;
  _actions;
  timeout;
  _timeoutStart;
  _timeoutTimer;
  _resolveClosed;
  _formdata;
  card_mod;
  uix;
  _popupStyles;
  _objectSelectorMonitor: ObjectSelectorMonitor;
  _initialStyle: string;
  _styleSequence: string[];
  _styleSequenceIndex: number;
  _expectingCloseEvent: boolean;
  private _popupCard?: HuiPopupCard;

  connectedCallback() {
    super.connectedCallback();
    this._objectSelectorMonitor = new ObjectSelectorMonitor(
      this,
      (value: boolean) => { this._formDataValid = value }
    );
  }

  updated(_changedProperties: PropertyValues): void {
    super.updated(_changedProperties);
    if (_changedProperties.has("hass") && this._popupCard) {
      this._popupCard.hass = this.hass;
    }
    if (_changedProperties.has("_styleAttributes")) {
      Object.keys(this._styleAttributes).forEach((key) => {
        if (this._styleAttributes[key]) {
          key.split(" ").forEach((k) => this.setAttribute(k, ""));
        } else {
          key.split(" ").forEach((k) => this.removeAttribute(k));
        }
      });
    }
  }

  public async showDialog(args: BrowserModPopupParams): Promise<void> {
    const title = args.title;
    const content = args.content;
    if (args.title) delete args.title; 
    if (args.content) delete args.content;
    await this.setupDialog(title, content, args as Object);
    this.openDialog();
  }

  async closeDialog(event?: CustomEvent) {
    // Logic to not Close twice when we close ourself and the event is coming from the dialog close event
    if (!event) {
      this._expectingCloseEvent = true;
    } if (event && this._expectingCloseEvent) {
      this._expectingCloseEvent = false;
      return true;
    }
    if (!this.open) return true;
    this.open = false;
    this._popupCard = undefined;
    this._objectSelectorMonitor.stopMonitoring();
    this.card?.remove?.();
    this.card = undefined;
    clearTimeout(this._timeoutTimer);
    this.style.removeProperty("--progress");
    this.style.removeProperty("--progress-transition-duration");
    if (this._autocloseListener) {
      window.browser_mod.removeEventListener(
        "browser-mod-activity",
        this._autocloseListener
      );
      this._autocloseListener = undefined;
    }
    this._actions?.dismiss_action?.();
    if ((this as any)._cardMod?.[0]) {
      (this as any)._cardMod[0].styles = "";
    }
    if ((this as any)._uix?.[0]) {
      (this as any)._uix[0].styles = "";
    }
    window.browser_mod.dispatchEvent(
      new CustomEvent("browser-mod-popup-closed",
        {
          detail: {
            popup: this,
          },
        }
      )
    );
    return true;
  }

  private _handleDialogClosed(event: CustomEvent) {
    // `closed` events from dialogs rendered by popup content bubble through the
    // popup dialog. Only the popup's own dialog is allowed to close the popup.
    if (event.target !== event.currentTarget) {
      // Keep nested dialog events from consuming the host's one-time `closed`
      // listener, which performs the popup's post-close cleanup.
      event.stopPropagation();
      return;
    }
    this.closeDialog(event);
  }

  openDialog() {
    this.open = true;
    this._expectingCloseEvent = false;
    this.updateComplete.then(async () => {
      if (this.adaptive && this.adaptive_force_bottom_sheet) {
        this.dialog._mode = "bottom-sheet";
        this.dialog._modeSet = true;
        if (this.timeout && !this.timeout_hide_progress) {
          await this.dialog?.updateComplete;
          const bottomSheet = this.dialog?.shadowRoot?.querySelector("ha-bottom-sheet");
          this._injectProgressToBottomSheet(bottomSheet as HTMLElement);
        }
      } else if (this.timeout && !this.timeout_hide_progress) {
        if (this.adaptive) {
          await this.dialog?.updateComplete;
          const bottomSheet = this.dialog?.shadowRoot?.querySelector("ha-bottom-sheet");
          if (bottomSheet) {
            this._injectProgressToBottomSheet(bottomSheet as HTMLElement);
          } else {
            const innerDialog = this.dialog?.shadowRoot?.querySelector("ha-dialog") as any;
            if (innerDialog?.updateComplete) await innerDialog.updateComplete;
            this._injectProgressToDialogHeader(innerDialog?.shadowRoot?.querySelector("ha-dialog-header"));
          }
        } else {
          await this.dialog?.updateComplete;
          this._injectProgressToDialogHeader(this.dialog?.shadowRoot?.querySelector("ha-dialog-header"));
        }
      }
    });

    if (this.timeout) {
      this._timeoutStart = new Date().getTime();
      this._timeoutTimer = setTimeout(() => this._timeout(), this.timeout);
    }
    this._autocloseListener = undefined;
    if (this._autoclose) {
      this._autocloseListener = () => this.do_close();
      window.browser_mod.addEventListener(
        "browser-mod-activity",
        this._autocloseListener,
        { once: true }
      );
    }

    customElements.whenDefined("card-mod").then(() => {
      (customElements.get("card-mod") as any)?.applyToElement?.(
        this,
        this.tag ? `browser-mod-popup-${this.tag}` : "more-info",
        this.card_mod?.style ?
          { style: this.card_mod.style, debug: this.card_mod?.debug ?? false } :
          { style: {}, debug: this.card_mod?.debug ?? false },
        {},
        true,
        "browser_mod-card_mod"
      );
    });

    customElements.whenDefined("uix-node").then(() => {
      (customElements.get("uix-node") as any)?.applyToElement?.(
        this,
        this.tag ? `browser-mod-popup-${this.tag}` : "more-info",
        (this.uix?.style ?? this.card_mod?.style) ?
          { style: this.uix?.style ?? this.card_mod.style, debug: this.uix?.debug ?? this.card_mod?.debug ?? false, theme: this.uix?.theme ?? this.card_mod?.theme ?? undefined } :
          { style: {}, debug: this.uix?.debug ?? this.card_mod?.debug ?? false, theme: this.uix?.theme ?? this.card_mod?.theme ?? undefined },
        {},
        true,
        "browser_mod-uix"
      );
    });

    this.updateComplete.then(() => {
      if (this._popupCard) this._applyPopupCardStyles(this._popupCard);
      if (this._formdata) {
        setTimeout(() => this._objectSelectorMonitor.startMonitoring(), 0);
      }
    });
    window.browser_mod.dispatchEvent(
      new CustomEvent(
        "browser-mod-popup-opened", 
        {
          detail: {
            popup: this,
          },
        }
      )
    );
    const afterClose = () => {
      // Only remove style attributes after close to not force an update during closing animation
      Object.keys(this._styleAttributes).forEach((key) => {
        key.split(" ").forEach((k) => this.removeAttribute(k));
        this._styleAttributes[key] = false;
      });
      this._styleSequenceIndex = undefined;
      // Workaround for bottom-sheet mode getting stuck
      if (this.adaptive && this.dialog) {
        const bottomSheet = this.dialog.shadowRoot?.querySelector("ha-bottom-sheet") as HTMLElement | null;
        if (bottomSheet) {
          bottomSheet.style.removeProperty("--dialog-transform");
          bottomSheet.style.removeProperty("--dialog-transition");
        }
      }
    }
    this.addEventListener("closed", () => afterClose(), { once: true });
  }

  _updateStyleAttributes(newStyle) {
    if (newStyle == "initial") newStyle = this._initialStyle;
    // Clear previous style attributes
    this._styleAttributes = this._styleAttributes || [];
    Object.keys(this._styleAttributes).forEach((key) => {
      this._styleAttributes[key] = false;
    });
    this._styleAttributes[newStyle] = true;
    this._popupStyles?.forEach((style) => {
      if (style.style === newStyle) {
        style.include_styles?.forEach((s) => {
          this._styleAttributes[s] = true;
        });
      }
    });
    // Copy array so lit picks up change
    this._styleAttributes = structuredClone(this._styleAttributes);
  }

  _setStyleAttribute(newStyle) {
    this._updateStyleAttributes(newStyle);
    this._styleSequenceIndex = this._styleSequence.indexOf(newStyle);
  }

  _cycleStyleAttributes(dir: string = "forward") {
    if (dir === "forward") {
      this._styleSequenceIndex = (this._styleSequenceIndex + 1) % this._styleSequence.length;
    } else {
      this._styleSequenceIndex = (this._styleSequenceIndex - 1 + this._styleSequence.length) % this._styleSequence.length;
    }
    this._updateStyleAttributes(this._styleSequence[this._styleSequenceIndex]);
  }


  async _build_card(config) {
    await waitForCardHelpers();
    // Loading the helpers also loads hui-card via HA's stack/grid cards.
    await window.loadCardHelpers();
    await customElements.whenDefined("hui-card");
    const card = document.createElement("hui-card") as HuiPopupCard;
    card.hass = this.hass ?? window.browser_mod.hass;
    card.config = config;
    card.preview = false;
    // HA manages the actual card's state subscriptions, lazy loading and rebuilds.
    card.addEventListener("card-updated", (event) => {
      if (event.composedPath()[0] === card) this._applyPopupCardStyles(card);
    });
    card.addEventListener("card-visibility-changed", (event) => {
      if (event.composedPath()[0] === card) this._applyPopupCardStyles(card);
    });
    card.load();
    this._popupCard = card;
    this.content = card;
  }

  private async _applyPopupCardStyles(wrapper: HuiPopupCard) {
    // The wrapper can emit a visibility change before attaching its inner card.
    await Promise.resolve();
    const card = wrapper._element;
    if (!card?.isConnected || this._popupCard !== wrapper || !this.open) return;
    await customElements.whenDefined(card.localName);
    await card.updateComplete;
    if (this._popupCard !== wrapper || !this.open || wrapper._element !== card || !card.isConnected) return;
    const root = card.shadowRoot;
    if (!root || root.querySelector("style.browser-mod-style")) return;
    const styleEl = document.createElement("style");
    styleEl.classList.add("browser-mod-style");
    styleEl.textContent = `
      ha-card {
        box-shadow: none !important;
        border: none !important;
      }`;
    root.appendChild(styleEl);
  }

  _setFormdata(schema) {
    for (const i of schema) {
        if (i["schema"]) {
          this._setFormdata(i["schema"]);
        } else if (i.name && i.default !== undefined) {
          this._formdata[i.name] = i.default;
        }
      }
   }

  async setupDialog(
    title,
    content,
    {
      adaptive = false,
      adaptive_allow_mode_change = false,
      adaptive_force_bottom_sheet = false,
      right_button = undefined,
      right_button_variant = "brand",
      right_button_appearance = "plain",
      right_button_action = undefined,
      right_button_close = true,
      left_button = undefined,
      left_button_variant = "brand",
      left_button_appearance = "plain",
      left_button_action = undefined,
      left_button_close = true,
      dismissable = true,
      dismiss_action = undefined,
      timeout = undefined,
      timeout_action = undefined,
      timeout_hide_progress = undefined,
      size = undefined,
      initial_style = undefined,
      style = undefined,
      autoclose = false,
      card_mod = undefined,
      uix = undefined,
      icon = undefined,
      icon_title = undefined,
      icon_action = undefined,
      icon_close = true,
      icon_class = undefined,
      icons = undefined,
      dismiss_icon = undefined,
      tag = undefined,
      popup_styles = undefined,
      style_sequence = undefined,
    } = {}
  ) {
    this._formdata = undefined;
    this._formDataValid = true;
    this.title = title;
    this.card = undefined;
    this._popupCard = undefined;
    this.card_mod = card_mod;
    this.uix = uix;
    this._initialStyle = initial_style ?? size ?? "normal";
    this._popupStyles = popup_styles;
    this._styleSequence = ensureArray(style_sequence ?? []);
    this._styleSequence = this._styleSequence.length > 0 ? this._styleSequence : ["wide", "normal"];
    this._setStyleAttribute(this._initialStyle);
    if (content && content instanceof HTMLElement) {
      // HTML Element content
      this.content = content;
    } else if (content && Array.isArray(content)) {
      // Form content
      loadHaForm();
      const form: any = document.createElement("ha-form");
      form.schema = content;
      form.computeLabel = (s) => s.label ?? s.name;
      form.hass = window.browser_mod.hass;
      this._formdata = {};
      this._setFormdata(content);
      form.data = this._formdata;
      provideHass(form);
      form.addEventListener("value-changed", (ev) => {
        this._formdata = { ...ev.detail.value };
        form.data = this._formdata;
      });
      form.addEventListener("closing", (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
      });
      this.content = form;
    } else if (content && typeof content === "object") {
      // Card content
      this.card = true;
      await this._build_card(content);
    } else {
      // Basic HTML content
      this.content = unsafeHTML(content);
    }
    this.adaptive = adaptive;
    this.adaptive_allow_mode_change = adaptive_allow_mode_change;
    this.adaptive_force_bottom_sheet = adaptive_force_bottom_sheet;
    this.right_button = right_button;
    this.right_button_variant = right_button_variant;
    this.right_button_appearance = right_button_appearance;
	  this.right_button_close = right_button_close;
    this.left_button = left_button;
    this.left_button_variant = left_button_variant;
    this.left_button_appearance = left_button_appearance;
    this.right_button_close = right_button_close;
    this.left_button = left_button;
    this.left_button_variant = left_button_variant;
    this.left_button_appearance = left_button_appearance;
    this.left_button_close = left_button_close;
    this.actions = right_button === undefined ? undefined : "";
    this.dismissable = dismissable;
    this.dismiss_icon = dismiss_icon;
    this.timeout = timeout;
    this.timeout_hide_progress = timeout_hide_progress;
    this._actions = {
      right_button_action,
      left_button_action,
      dismiss_action,
      timeout_action,
    };
    this.tag = tag;
    this._style = style;
    this._autoclose = autoclose;
    if (icons) {
      this.icons = [];
      const iconDefaults = { 
        icon: undefined,
        title: undefined,
        action: undefined,
        close: true,
        class: undefined
      }
      icons.forEach((icon, index) => {
        this.icons[index] = { ...iconDefaults, ...icon }
      });
    } else if (icon) {
      this.icons = [
        { 
          icon: icon, 
          title: icon_title, 
          action: icon_action,
          close: icon_close,
          class: icon_class,
        }
      ];
    } else {
      this.icons = [];
    }
  }

  async do_close() {
    const action = this._actions?.dismiss_action;
    if (this._actions?.dismiss_action) this._actions.dismiss_action = undefined;
    await window.browser_mod.closePopup({tag: this.tag ?? ""});
    action?.(this._formdata);
    this._objectSelectorMonitor.stopMonitoring();
  }

  async _primary() {
    if (this._actions?.dismiss_action) this._actions.dismiss_action = undefined;
      if (this.right_button_close === true) await this.do_close();
    this._actions?.right_button_action?.(this._formdata);
  }
  async _secondary() {
    if (this._actions?.dismiss_action) this._actions.dismiss_action = undefined;
    if (this.left_button_close === true) await this.do_close();
    this._actions?.left_button_action?.(this._formdata);
  }
  async _timeout() {
    if (this._actions?.dismiss_action) this._actions.dismiss_action = undefined;
    await this.do_close();
    this._actions?.timeout_action?.();
  }
  async _icon_action(index) {
    if (this._actions?.dismiss_action) this._actions.dismiss_action = undefined;
    if (this.icons?.[index]?.close) await this.do_close();
    await this.icons?.[index]?.action?.();
  }

  _injectProgressToDialogHeader(headerEl: Element | null) {
    if (!headerEl?.shadowRoot) return;
    let progressEl = headerEl.shadowRoot.querySelector(".browser-mod-progress-bar") as HTMLElement;
    if (!progressEl) {
      (headerEl as HTMLElement).style.position = "relative";
      progressEl = document.createElement("div");
      progressEl.classList.add("browser-mod-progress-bar");
      progressEl.style.cssText = `
        position: absolute;
        top: 0;
        left: 0;
        height: 3px;
        width: 100%;
        background: var(--primary-color);
        z-index: 10;
        pointer-events: none;
        transform: scaleX(1);
        transform-origin: left;
        will-change: transform;
      `;
      headerEl.shadowRoot.prepend(progressEl);
    }
    this._animateTimeoutProgress(progressEl);
  }

  _injectProgressToBottomSheet(bottomSheetEl: HTMLElement | null) {
    if (!bottomSheetEl) return;
    let progressEl = bottomSheetEl.querySelector(".browser-mod-progress-bar") as HTMLElement;
    if (!progressEl) {
      progressEl = document.createElement("div");
      progressEl.classList.add("browser-mod-progress-bar");
      progressEl.setAttribute("slot", "header");
      progressEl.style.cssText = `
        position: absolute;
        top: 0;
        left: 0;
        height: 3px;
        width: 100%;
        background: var(--primary-color);
        z-index: 10;
        pointer-events: none;
        transform: scaleX(1);
        transform-origin: left;
        will-change: transform;
      `;
      bottomSheetEl.prepend(progressEl);
    }
    this._animateTimeoutProgress(progressEl);
  }

  _animateTimeoutProgress(progressEl: HTMLElement) {
    if (!this.timeout || this.timeout_hide_progress || !this.open) return;
    const elapsed = Date.now() - this._timeoutStart;
    const remaining = Math.max(0, this.timeout - elapsed);
    progressEl.getAnimations().forEach((animation) => animation.cancel());
    progressEl.animate(
      [{ transform: `scaleX(${Math.max(0, 1 - elapsed / this.timeout)})` }, { transform: "scaleX(0)" }],
      { duration: remaining, easing: "linear", fill: "forwards" }
    );
  }

  render() {
    if (!this.open) return html``;
    const innerContent = html`
      ${this.title
        ? html`
          ${this.dismissable
            ? html`
                <ha-icon-button
                  data-dialog="close"
                  slot="headerNavigationIcon"
                >
                  <ha-icon 
                    .icon=${this.dismiss_icon || "mdi:close"}>
                  </ha-icon>
                </ha-icon-button>
              `
            : html`<div slot="headerNavigationIcon"></div>`}
          <span 
            slot="headerTitle" 
            @click=${() => { this._cycleStyleAttributes() }} 
            .title="${this.title}"
            class="title"
          >${this.title}</span>
          ${this.icons 
            ?
              repeat(
                this.icons,
                (icon, index) => html`
                  <ha-icon-button
                    slot="headerActionItems"
                    title=${icon.title ?? ""}
                    @click=${() => { this.blur(); this._icon_action(index)} }
                    class=${ifDefined(icon.class)}
                  >
                    <ha-icon .icon=${icon.icon}></ha-icon>
                  </ha-icon-button>
                `
              )
            : "" }
          `
        : html``}
      <div data-close-anchor="${BROWSER_MOD_CLOSE_ANCHOR}" class="${BROWSER_MOD_CLOSE_ANCHOR}" data-dialog="close"></div>
      <div class="content" tabindex="-1" dialogInitialFocus>
        <div class="container">${this.content}</div>
      </div>
      ${this.left_button !== undefined || this.right_button !== undefined ?
        html`
        <footer slot="footer">
          ${this.left_button !== undefined
            ? html`
                <ha-button
                  variant=${this.left_button_variant}
                  appearance=${this.left_button_appearance}
                  @click=${this._secondary}
                  class="action-button"
                >${this.left_button}</ha-button>
              `
            : html`<div></div>`}
          ${this.right_button !== undefined
            ? html`
                <ha-button
                  variant=${this.right_button_variant}
                  appearance=${this.right_button_appearance}
                  @click=${this._primary}
                  class="action-button"
                  ?disabled=${!this._formDataValid}
                >${this.right_button}</ha-button>
              `
            : ""}
          </footer>` : "" }
      <style>
        ${this.getDynamicStyles()}
      </style>
    `;
    if (this.adaptive) {
      return html`
        <ha-adaptive-dialog
          .hass=${this.hass}
          .open=${this.open}
          @closed=${(event: CustomEvent) => this._handleDialogClosed(event)}
          ?prevent-scrim-close=${!this.dismissable}
          ?without-header=${!this.title}
          ?allow-mode-change=${this.adaptive_allow_mode_change}
          flexContent
        >
          ${innerContent}
        </ha-adaptive-dialog>
      `;
    }
    // Type is set to "" so we don't get "standard" dialog CSS except for classic
    return html`
      <ha-dialog
        .hass=${this.hass}
        .open=${this.open}
        type=${this._styleAttributes["classic"] ? "" : "standard"}
        @closed=${(event: CustomEvent) => this._handleDialogClosed(event)}
        ?prevent-scrim-close=${!this.dismissable}
        ?without-header=${!this.title}
        flexContent
      >
        ${innerContent}
      </ha-dialog>
    `;
  }

  getDynamicStyles() {
    const styles = `
      :host {
        ${this._style ?? ""}
      }
      ${this._popupStyles?.filter((style) => style.styles)
        .map((style) =>
          style.style == 'all' ?
            `:host {
          ${style.styles}
        }` : 
        `:host([${style.style}]) {
          ${style.styles}
        }`
      ).join("\n")}
    `;
    return styles;
  }

  static get styles() {
    return css`
      ha-dialog .form, ha-adaptive-dialog .form {
        color: var(--primary-text-color);
      }

      a {
        color: var(--primary-color);
      }

      ha-dialog, ha-adaptive-dialog {
        --dialog-surface-margin-top: var(--ha-space-10, 40px);
        --popup-max-height: calc(100svh - var(--dialog-surface-margin-top) - var(--ha-space-2) - var(--safe-area-inset-bottom, 0px));
        --padding-x: var(--popup-padding-x, 24px);
        --padding-y: var(--popup-padding-y, 20px);
        --popup-width: var(--popup-min-width, 580px);
        --ha-dialog-border-radius: var(--popup-border-radius, 28px);
        --ha-dialog-width-md: var(--popup-width);
        --ha-dialog-width-full: var(--popup-width-full, min(95vw, var(--safe-width)));
        --ha-dialog-max-width: var(--popup-max-width, 600px);
        --ha-dialog-min-height: var(--popup-min-height);
        --ha-dialog-max-height: var(--popup-max-height);
        --dialog-content-padding: 0;
        --ha-bottom-sheet-max-width: var(--popup-max-width, 600px);
      }

      .browser-mod-close-anchor {
        width: 0;
        height: 0;
        display: none;
        visibility: hidden;
      }
      .content {
        /* The popup dialog itself needs zero native padding because the
         * container below provides it. Reset the inherited value here so
         * dialogs rendered by popup cards retain their own default padding. */
        --dialog-content-padding: initial;
        -webkit-tap-highlight-color: rgba(0, 0, 0, 0);
        -webkit-focus-ring-color: rgba(0, 0, 0, 0);
        outline: none !important;
      }
      .content .container {
        padding: 8px 24px 20px 24px;
        -webkit-tap-highlight-color: rgba(0, 0, 0, 0);
        -webkit-focus-ring-color: rgba(0, 0, 0, 0);
        outline: none !important;
      }
      :host([card]) .content .container {
        padding: 8px 8px 20px 8px;
      }
      :host([card]) .container > hui-card {
        display: block;
      }
      .title {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        -webkit-user-select: none;
        user-select: none;
        color: var(--primary-text-color);
      }

      ha-icon-button > * {
        display: flex;
      }

      ha-dialog-header > span {
        overflow: hidden;
        text-overflow: ellipsis;
        cursor: default;
      }

      footer {
        display: flex;
        gap: var(--ha-space-3);
        justify-content: space-between;
        align-items: center;
        width: 100%;
      }

      :host([wide]) ha-dialog, :host([wide]) ha-adaptive-dialog {
        --popup-width: var(--popup-wide-width, 90vw);
      }
      :host([wide]) ha-dialog > .content {
        width: max(var(--popup-width, 580px), calc(var(--popup-width, 580px) - 2 * var(--padding-x)));
      }

      :host([classic]) ha-dialog, :host([classic]) ha-adaptive-dialog {
        --dialog-surface-margin-top: var(--ha-space-10, 40px);
        --popup-border-radius: var(--popup-border-radius, 28px);
        --popup-min-height: 10%;
        --popup-max-height: calc(100% - 80px);
      }

      :host([fullscreen]) ha-dialog, :host([fullscreen]) ha-adaptive-dialog {
        --popup-min-height: 100%;
        --popup-max-height: 100%;
        --dialog-surface-margin-top: 0px;
        --popup-border-radius: 0px;
        --dialog-surface-margin-top: 0px;
        --popup-width: 100vw;
        --popup-max-width: 100vw;
        --popup-width-full: 100vw;
      }

      :host([fullscreen]) .content {
        height: calc(
          100vh - var(--header-height) - var(--footer-height) - 2 *
            var(--padding-y) - 16px
        );
      }

      @media all and (max-width: 450px), all and (max-height: 500px) {
        ha-dialog, ha-adaptive-dialog {
          --popup-width: calc(
            100vw - var(--safe-area-inset-right) - var(--safe-area-inset-left)
          );
          --popup-max-width: calc(
            100vw - var(--safe-area-inset-right) - var(--safe-area-inset-left)
          );
          --popup-width-full: calc(
            100vw - var(--safe-area-inset-right) - var(--safe-area-inset-left)
          );
          --popup-min-height: 100%;
          --popup-max-height: 100%;
          --dialog-surface-margin-top: 0;
          --popup-border-radius: 0;
        }
        :host([wide]) .content {
          width: 100vw;
        }
        :host([classic]) ha-dialog, :host([classic]) ha-adaptive-dialog {
          --popup-width: calc(
            97vw - var(--safe-area-inset-right) - var(--safe-area-inset-left)
          );
          --popup-max-width: calc(
            97vw - var(--safe-area-inset-right) - var(--safe-area-inset-left)
          );
          --popup-width-full: calc(
            97vw - var(--safe-area-inset-right) - var(--safe-area-inset-left)
          );
          /* ha-dialog does a transform of that is only reset for standard type which class style does not use */
          /* So adjust by the opposite of the transform as we can't easily set transform none as wa-dialog is in shadow DOM */
          --dialog-surface-margin-top: calc(var(--ha-space-10, 40px) + var(--safe-area-inset-top) +             
            calc(var(--safe-area-offset-bottom, 0px) - var(--safe-area-offset-top, 0px))
          );
        }
      }

      @media all and (min-width: 600px) and (min-height: 501px) {
        ha-dialog, ha-adaptive-dialog {
          --dialog-surface-margin-top: calc(var(--ha-space-10, 40px));
          --popup-max-height: calc(100svh - var(--dialog-surface-margin-top) - var(--ha-space-2) - var(--safe-area-inset-bottom, 0px));
        }
      }
    `;
  }
}
