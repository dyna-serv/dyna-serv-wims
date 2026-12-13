import { describe, expect, it } from "vitest";
import type { HelpVisibilityContext } from "../visibility";
import { filterVisibleHelpGuides } from "../visibility";

const context = (
  grants: HelpVisibilityContext["grants"],
  activeRoleKeys: string[] = [],
): HelpVisibilityContext => ({
  activeRoleKeys,
  grants,
  partyScopes: [],
});

describe("filterVisibleHelpGuides", () => {
  it("uses the union of grants from multiple active roles", () => {
    const result = filterVisibleHelpGuides(context([
      { resource: "reporting", action: "read", scopeKind: "global" },
      { resource: "documents", action: "read", scopeKind: "assigned_party" },
    ]));

    expect(result.map((guide) => guide.id)).toContain("reports");
    expect(result.map((guide) => guide.id)).toContain("documents");
    expect(result.map((guide) => guide.id)).not.toContain("billing");
  });

  it("keeps authenticated-only guides visible without capabilities and hides gated guides", () => {
    const ids = filterVisibleHelpGuides(context([])).map((guide) => guide.id);

    expect(ids).toContain("home");
    expect(ids).toContain("profile");
    expect(ids).toContain("design-system");
    expect(ids).not.toContain("billing");
    expect(ids).not.toContain("migration");
  });

  it("requires all migration capabilities and its active administrator role", () => {
    const partial = filterVisibleHelpGuides(context([
      { resource: "parties", action: "manage", scopeKind: "global" },
      { resource: "items", action: "manage", scopeKind: "global" },
      { resource: "locations", action: "manage", scopeKind: "global" },
    ], ["supervisor"])).map((guide) => guide.id);
    expect(partial).not.toContain("migration");

    const administrator = filterVisibleHelpGuides(context([
      { resource: "parties", action: "manage", scopeKind: "global" },
      { resource: "items", action: "manage", scopeKind: "global" },
      { resource: "locations", action: "manage", scopeKind: "global" },
    ], ["administrator"])).map((guide) => guide.id);
    expect(administrator).toContain("migration");
  });

  it("does not treat visibility as authorization", () => {
    // A capability can make the guide discoverable; actual route authorization
    // remains the responsibility of the page and server action guards.
    expect(filterVisibleHelpGuides(context([
      { resource: "reporting", action: "financial_read", scopeKind: "global" },
    ])).map((guide) => guide.id)).toContain("billing");
  });

  it("only lists organization portal guidance when an organization scope is resolved", () => {
    const portalGrant = [{ resource: "documents", action: "read", scopeKind: "assigned_party" as const }];
    expect(filterVisibleHelpGuides(context(portalGrant)).map((guide) => guide.id)).not.toContain("portal");
    const scopedContext = { ...context(portalGrant), partyScopes: [{ partyId: "party-1", flowType: null }] };
    expect(filterVisibleHelpGuides(scopedContext).map((guide) => guide.id)).toContain("portal");
  });
});
