import { compare_deep } from "../../helpers";

// HA can recreate a preview from the resolved config object. Keep its original
// placeholders without adding Browser Mod's source config to HA's config data.
const sourceConfigs = new WeakMap<object, Record<string, unknown>>();

export function getSourceConfig(config: Record<string, unknown>): Record<string, unknown> {
  return sourceConfigs.get(config) ?? config;
}

/** Keep HA's visibility conditions in sync with the resolved browser entities. */
export function updateHostConfig(
  element: HTMLElement,
  hostTag: string,
  cardType: string,
  marker: string,
  config: Record<string, unknown>,
  sourceConfig: Record<string, unknown>
): void {
  const host: any = element.parentElement?.closest(hostTag);
  // A tile or badge can also be rendered in a popup or another custom wrapper.
  if (!host || host.config?.type !== cardType) return;

  const resolvedConfig = { ...config, [marker]: true, type: cardType };
  if (compare_deep(host.config, resolvedConfig)) {
    sourceConfigs.set(host.config, sourceConfig);
  } else {
    sourceConfigs.set(resolvedConfig, sourceConfig);
    host.config = resolvedConfig;
  }
}
