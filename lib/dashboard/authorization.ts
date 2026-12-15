import { WIDGET_REGISTRY, type DashboardConfiguration, type WidgetKey } from "./config";

export function getWidgetCapabilityChoices(key: WidgetKey): readonly string[] {
  const definition = WIDGET_REGISTRY[key];
  if ("alternativeCapabilityGroups" in definition) return definition.alternativeCapabilityGroups.flat();
  return "anyCapabilities" in definition ? definition.anyCapabilities : [];
}

export function canUseDashboardWidget(key: WidgetKey, grants: ReadonlySet<string>): boolean {
  const definition = WIDGET_REGISTRY[key];
  const alternativesMatch = "alternativeCapabilityGroups" in definition
    ? definition.alternativeCapabilityGroups.some((group) => group.every((capability) => grants.has(capability)))
    : getWidgetCapabilityChoices(key).length === 0 || getWidgetCapabilityChoices(key).some((capability) => grants.has(capability));
  return WIDGET_REGISTRY[key].requiredCapabilities.every((capability) => grants.has(capability)) &&
    alternativesMatch;
}

export function getDashboardWidgetCapabilities(keys: readonly WidgetKey[]): string[] {
  return [...new Set(keys.flatMap((key) => [
    ...WIDGET_REGISTRY[key].requiredCapabilities, ...getWidgetCapabilityChoices(key),
  ]))];
}

/** Capabilities a server save must recheck for the requested widget set. */
export function getRequiredWidgetCapabilities(configuration: DashboardConfiguration): string[] {
  return [...new Set(configuration.widgets.flatMap((widget) =>
    WIDGET_REGISTRY[widget.widgetKey].requiredCapabilities,
  ))];
}

export function hasWidgetCapabilities(
  configuration: DashboardConfiguration,
  grantedCapabilities: ReadonlySet<string>,
): boolean {
  return getRequiredWidgetCapabilities(configuration).every((capability) =>
    grantedCapabilities.has(capability),
  );
}
