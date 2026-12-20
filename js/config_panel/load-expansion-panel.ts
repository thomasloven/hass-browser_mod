import { waitForCardHelpers } from "../helpers";

/** Load the expansion panel through Home Assistant's grid card editor. */
export async function loadHaExpansionPanel(): Promise<void> {
  if (customElements.get("ha-expansion-panel")) return;

  await waitForCardHelpers();
  const helpers = await window.loadCardHelpers();
  const card = await helpers.createCardElement({ type: "grid", cards: [] });
  await card.constructor.getConfigElement();
  await customElements.whenDefined("ha-expansion-panel");
}
