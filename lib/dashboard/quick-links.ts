import { ROUTE_REGISTRY } from "@/lib/shell/registry";

const QUICK_LINKS = [
  { routeId: "receiving", label: "Receiving", capabilities: ["receiving.view"] },
  { routeId: "inventory", label: "Master Inventory", capabilities: ["pick_list.read"] },
  // The outgoing page requires read access; execution is checked within its actions.
  { routeId: "outgoing", label: "Outgoing", capabilities: ["pick_list.read"] },
  { routeId: "approvals", label: "Approval Queue", capabilities: ["fifo_override.approve"] },
  // The reports page accepts either capability.
  { routeId: "reports", label: "Reports and Analytics", capabilities: ["reporting.read", "reporting.financial_read"] },
] as const;

export const DASHBOARD_QUICK_LINK_CAPABILITIES: readonly string[] = [
  ...new Set(QUICK_LINKS.flatMap<string>((link) => [...link.capabilities])),
];

export type DashboardQuickLink = { label: string; href: string };

/** Resolve only approved, launched office/shared routes using server-authorized capabilities. */
export function getDashboardQuickLinks(authorizedCapabilities: readonly string[]): DashboardQuickLink[] {
  const granted = new Set(authorizedCapabilities);
  return QUICK_LINKS.flatMap((link) => {
    if (!link.capabilities.some((capability) => granted.has(capability))) return [];
    const route = ROUTE_REGISTRY.find((entry) => entry.id === link.routeId);
    if (!route || route.launchStatus !== "launch" || (route.surface !== "office" && route.surface !== "shared") || route.path.includes("[")) return [];
    return [{ label: link.label, href: route.path }];
  });
}
