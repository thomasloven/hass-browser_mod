// A panel URL path cannot contain a slash. A non-empty value also prevents
// Home Assistant from falling back to the system or browser default.
const NO_DEFAULT_PANEL = "__browser_mod_no_default__/";

// The sidebar setting may apply to many users, so no single user's default
// belongs in the editor. Home Assistant still resolves it when displaying the
// real sidebar. Older dialogs use hass; newer ones consume _config.
export function maskSidebarDialogDefault(dialog: any, property: string) {
  let source = dialog[property];
  const mask = (value) => value && ({
    ...value,
    userData: { ...value.userData, default_panel: NO_DEFAULT_PANEL },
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
