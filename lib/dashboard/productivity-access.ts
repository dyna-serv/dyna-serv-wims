/** Capabilities must come from server-side global permission checks. */
export function getProductivityAccess(authorizedCapabilities: readonly string[]) {
  const granted = new Set(authorizedCapabilities);
  const has = (capability: string) => granted.has(capability);
  return {
    approvals: has("fifo_override.approve"),
    inspections: has("inspection.perform"),
    discrepancies: has("receiving.view"),
    picks: has("pick_list.read"),
    receiving: has("receiving.view"),
    outgoing: has("pick_list.read"),
    lowStock: has("reporting.read") && has("inventory.read") && has("items.read") && has("pick_list.read"),
    aging: has("reporting.read") && has("inventory.read") && has("items.read"),
    stockCounts: has("cycle_count.view"),
    occupancy: has("reporting.read") && has("inventory.read") && has("items.read") && has("locations.read"),
  };
}
