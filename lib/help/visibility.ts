import type { AuthorizationContext, Grant } from "@/lib/rbac/session";
import { filterVisibleRoutes } from "@/lib/shell/navigation";
import type { PageGuide } from "./catalog";
import { PAGE_GUIDES } from "./catalog";

export type HelpVisibilityContext = Pick<AuthorizationContext, "grants" | "activeRoleKeys" | "partyScopes">;

/**
 * Filters static guide discovery for Profile using the shell's existing
 * presentation capability filter. This is not route authorization; protected
 * pages and actions remain guarded by their owning server checks.
 *
 * `requiredAnyCapabilities` follows OR semantics. The optional all-of and
 * active-role fields represent route gates which the source page combines
 * conjunctively (currently data migration).
 */
export function filterVisibleHelpGuides(
  context: HelpVisibilityContext,
  guides: readonly PageGuide[] = PAGE_GUIDES,
): readonly PageGuide[] {
  const needed = new Set<string>();
  for (const guide of guides) {
    for (const capability of guide.requiredAnyCapabilities) needed.add(capability);
    for (const capability of guide.requiredAllCapabilities ?? []) needed.add(capability);
  }

  const syntheticRoutes = [...needed].map((capability, index) => ({
    id: `help-capability-${index}`,
    path: `/__help_capability_${index}`,
    surface: "shared" as const,
    capability,
    featureSpecs: ["29-page-help-and-guidance"],
    launchStatus: "launch" as const,
    group: "Account" as const,
  }));
  const visibleCapabilityIds = new Set(
    filterVisibleRoutes(context, syntheticRoutes).map((route) => route.id),
  );
  const visibleCapabilities = new Set(
    syntheticRoutes
      .filter((route) => visibleCapabilityIds.has(route.id))
      .map((route) => route.capability),
  );
  const roleKeys = new Set(context.activeRoleKeys);

  return guides.filter((guide) => {
    const any = guide.requiredAnyCapabilities;
    const hasAny = any.length === 0 || any.some((capability) => visibleCapabilities.has(capability));
    const all = guide.requiredAllCapabilities ?? [];
    const hasAll = all.every((capability) => visibleCapabilities.has(capability));
    const hasRoles = (guide.requiredActiveRoleKeys ?? []).every((role) => roleKeys.has(role));
    const hasPartyScope = !guide.requiresPartyScope || context.partyScopes.length > 0;
    return hasAny && hasAll && hasRoles && hasPartyScope;
  });
}

// A compile-time assertion keeps test fixtures aligned with the RBAC grant shape.
export type HelpVisibilityGrant = Grant;
