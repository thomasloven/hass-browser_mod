import { compare_deep } from "../../helpers";

/** Keep HA's visibility conditions in sync with the resolved browser entities. */
export function updateHostConfig(
  element: HTMLElement,
  hostTag: string,
  cardType: string,
  marker: string,
  config: Record<string, unknown>
): void {
  const host: any = element.parentElement?.closest(hostTag);
  // A tile or badge can also be rendered in a popup or another custom wrapper.
  if (!host || host.config?.type !== cardType) return;

  const resolvedConfig = { ...config, [marker]: true, type: cardType };
  if (!compare_deep(host.config, resolvedConfig)) host.config = resolvedConfig;
}
