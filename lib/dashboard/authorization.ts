import { WIDGET_REGISTRY, type DashboardConfiguration } from "./config";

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
