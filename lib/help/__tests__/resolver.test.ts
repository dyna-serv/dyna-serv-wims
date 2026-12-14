import { describe, expect, it } from "vitest";
import { HELP_ROUTES, PAGE_GUIDES, PLANNED_HELP_ROUTES } from "../catalog";
import { resolveHelpRoute } from "../resolver";

describe("page help catalog and route resolver", () => {
  it("has unique route patterns and guide identifiers", () => {
    expect(HELP_ROUTES).toHaveLength(77);
    expect(new Set(HELP_ROUTES.map((route) => route.pattern)).size).toBe(HELP_ROUTES.length);
    expect(new Set(PAGE_GUIDES.map((guide) => guide.id)).size).toBe(PAGE_GUIDES.length);
  });

  it("maps every active route to an existing guide", () => {
    for (const route of HELP_ROUTES.filter((entry) => entry.status === "active" || entry.status === "exception")) {
      expect(PAGE_GUIDES.some((guide) => guide.id === route.guideId), route.pattern).toBe(true);
    }
  });

  it("resolves dynamic and nested paths to the most specific matching route", () => {
    expect(resolveHelpRoute("/receiving/WRR-01/receive/pallet/DRAFT-01/place")?.route.pattern)
      .toBe("/receiving/[wrrId]/receive/pallet/[draftId]/place");
    expect(resolveHelpRoute("/billing-pricing/contracts/CONTRACT-1/rules/new")?.route.pattern)
      .toBe("/billing-pricing/contracts/[id]/rules/new");
  });

  it("normalizes query strings, hashes, and one trailing slash", () => {
    expect(resolveHelpRoute("/billing?tab=vmi")?.guide?.id).toBe("billing");
    expect(resolveHelpRoute("/inventory/#stock")?.guide?.id).toBe("inventory");
  });

  it("resolves documented aliases to the inventory guide", () => {
    for (const pathname of ["/transfers", "/inspection"]) {
      const result = resolveHelpRoute(pathname);
      expect(result?.route.status).toBe("alias");
      expect(result?.guide?.id).toBe("inventory");
      expect(result?.destination).toBe("/inventory?tab=inspection");
    }
  });

  it("keeps planned portal routes inactive", () => {
    expect(PLANNED_HELP_ROUTES.map((route) => route.pattern)).toEqual([
      "/portal/notifications",
      "/portal/labels",
    ]);
    expect(resolveHelpRoute("/portal/notifications")).toBeNull();
    expect(resolveHelpRoute("/portal/labels")).toBeNull();
  });

  it("marks print and receipt surfaces as exceptions", () => {
    expect(resolveHelpRoute("/receiving/WRR-01/print")?.route.disposition).toBe("print-only");
    expect(resolveHelpRoute("/pick-lists/PL-01/receipt")?.route.disposition).toBe("print-only");
  });

  it("does not match prefixes or unregistered routes", () => {
    expect(resolveHelpRoute("/inventory-extra")).toBeNull();
    expect(resolveHelpRoute("/not-a-route")).toBeNull();
  });

  it("does not perform authorization filtering", () => {
    // Authorization is intentionally a consumer responsibility; the resolved
    // route is content metadata only and has no grants/role-derived result.
    expect(resolveHelpRoute("/billing-pricing")?.route.pattern).toBe("/billing-pricing");
    expect(resolveHelpRoute("/billing-pricing")?.route).not.toHaveProperty("capability");
  });
});
