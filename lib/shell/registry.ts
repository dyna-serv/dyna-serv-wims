// Typed route catalog for the shell.
//
// Traceability: specs/05-ui-shell-and-navigation/design.md §3.2 (route
// inventory table) and §5 (typed navigation registry contract).
//
// This module owns ONLY the static route catalog. It performs no
// capability filtering (lib/shell/navigation.ts), no active-route matching
// (lib/shell/active-route.ts), and no authorization decision of any kind —
// per design.md §5, "The registry SHALL not be treated as an authorization
// boundary."

export type ShellSurface = "floor" | "office" | "shared" | "party";
export type RouteLaunchStatus = "launch" | "planned";

export type NavGroup =
  | "Main"
  | "Reports"
  | "Master Data"
  | "System"
  | "Account"
  | "Organization Portal";

export const NAV_GROUP_ORDER: readonly NavGroup[] = [
  "Main",
  "Reports",
  "Master Data",
  "System",
  "Account",
  "Organization Portal",
];

export interface RouteRegistryEntry {
  id: string;
  path: string;
  surface: ShellSurface;
  capability: string;
  /** Additional capabilities that can make the route visible in navigation. */
  alternateCapabilities?: readonly string[];
  featureSpecs: readonly string[];
  launchStatus: RouteLaunchStatus;
  group: NavGroup;
  offlineFeatureGated?: boolean;
}

export const ROUTE_REGISTRY: readonly RouteRegistryEntry[] = [
  {
    id: "root",
    path: "/",
    surface: "shared",
    capability: "none",
    featureSpecs: ["05-ui-shell-and-navigation"],
    launchStatus: "launch",
    group: "Main",
  },
  {
    id: "receiving",
    path: "/receiving",
    surface: "shared",
    capability: "receiving.view",
    featureSpecs: ["07-incoming-receiving"],
    launchStatus: "launch",
    group: "Main",
  },
  {
    id: "receiving-detail",
    path: "/receiving/[wrr_id]",
    surface: "floor",
    capability: "receiving.view",
    featureSpecs: ["07-incoming-receiving"],
    launchStatus: "launch",
    group: "Main",
  },
  {
    // Gap G2 (2026-12-10): the floor receive loop and putaway step live on
    // their own route so navigation can hide during the scan flow.
    id: "receiving-receive",
    path: "/receiving/[wrr_id]/receive",
    surface: "floor",
    capability: "receiving.scan",
    featureSpecs: ["07-incoming-receiving"],
    launchStatus: "launch",
    group: "Main",
  },
  {
    id: "inventory",
    path: "/inventory",
    surface: "shared",
    capability: "pick_list.read",
    featureSpecs: ["08-outgoing-withdrawal-and-two-stage-commitment"],
    launchStatus: "launch",
    group: "Main",
  },
  {
    id: "outgoing",
    path: "/outgoing",
    surface: "shared",
    capability: "pick_list.execute",
    featureSpecs: ["08-outgoing-withdrawal-and-two-stage-commitment"],
    launchStatus: "launch",
    group: "Main",
  },
  {
    id: "inventory-pick-list-execute",
    path: "/pick-lists/[pickListId]/pick",
    surface: "floor",
    capability: "pick_list.execute",
    featureSpecs: ["08-outgoing-withdrawal-and-two-stage-commitment"],
    launchStatus: "launch",
    group: "Main",
  },
  {
    id: "inventory-pick-list-dispatch",
    path: "/pick-lists/[pickListId]/dispatch",
    surface: "floor",
    capability: "dispatch.execute",
    featureSpecs: ["08-outgoing-withdrawal-and-two-stage-commitment"],
    launchStatus: "launch",
    group: "Main",
  },
  {
    id: "documents",
    path: "/documents",
    surface: "office",
    capability: "documents.read",
    featureSpecs: ["10-pick-list-and-acknowledgement-receipt"],
    launchStatus: "launch",
    group: "Reports",
  },
  {
    id: "approvals",
    path: "/approvals",
    surface: "shared",
    capability: "fifo_override.request",
    alternateCapabilities: ["fifo_override.approve"],
    featureSpecs: ["09-approval-queue"],
    launchStatus: "launch",
    group: "Main",
  },
  {
    id: "enrollment",
    path: "/enrollment",
    surface: "office",
    capability: "parties.read",
    featureSpecs: ["06-party-and-item-enrollment"],
    launchStatus: "launch",
    group: "Master Data",
  },
  {
    id: "billing-pricing",
    path: "/billing-pricing",
    surface: "office",
    capability: "reporting.financial_read",
    featureSpecs: ["12-vmi-billing", "13-trading-orders-and-pricing"],
    // Was "planned" — corrected 2026-08-24: the page now reads real data via
    // getVmiCbmLedgerSummary/getTradingMarginLedger (lib/billing/queries/),
    // no mock arrays remain. See revision-log.md.
    launchStatus: "launch",
    group: "Master Data",
  },
  {
    id: "migration",
    path: "/migration",
    surface: "office",
    // Keep the route discoverable to administrators with the migration's
    // operational master-data grant. The page and server actions perform the
    // stricter administrator + item/location/rate-card checks themselves.
    capability: "parties.manage",
    featureSpecs: ["24-data-migration-and-seeding"],
    launchStatus: "launch",
    group: "Master Data",
  },
  {
    id: "reports",
    path: "/reports",
    surface: "office",
    // Financial reporting access is an office-level reporting grant and is
    // assigned to Supervisor/Administrator alongside reporting.read. Using it
    // here keeps the Reports entry available when an older role assignment
    // has only the financial grant applied.
    capability: "reporting.financial_read",
    featureSpecs: ["16-reporting-and-analytics"],
    // Was "planned" — confirmed stale (2026-08-17): the page is fully wired
    // to real query modules (getInventoryKpis, getWrrVolumeTrend,
    // getPickListVolumeTrend, getActivityHeatmap, etc.), zero TODO/mock
    // markers. See revision-log.md's "Reports/Billing nav visibility" entry.
    launchStatus: "launch",
    group: "Reports",
  },
  {
    id: "profile",
    path: "/profile",
    surface: "shared",
    capability: "none",
    featureSpecs: ["21-user-profile-and-settings"],
    launchStatus: "launch",
    group: "Account",
  },
  {
    id: "settings",
    path: "/settings",
    surface: "office",
    capability: "users.read",
    featureSpecs: ["21-user-profile-and-settings"],
    launchStatus: "launch",
    group: "Account",
  },
  {
    id: "portal",
    path: "/portal",
    surface: "party",
    capability: "none",
    featureSpecs: ["22-parties-portal"],
    launchStatus: "launch",
    group: "Organization Portal",
  },
  {
    id: "portal-inventory",
    path: "/portal/inventory",
    surface: "party",
    capability: "reporting.read",
    featureSpecs: ["22-parties-portal"],
    launchStatus: "launch",
    group: "Organization Portal",
  },
  {
    id: "portal-orders",
    path: "/portal/orders",
    surface: "party",
    capability: "pick_list.read",
    featureSpecs: ["22-parties-portal"],
    launchStatus: "launch",
    group: "Organization Portal",
  },
  {
    id: "portal-documents",
    path: "/portal/documents",
    surface: "party",
    capability: "documents.read",
    featureSpecs: ["22-parties-portal"],
    launchStatus: "launch",
    group: "Organization Portal",
  },
  {
    id: "portal-notifications",
    path: "/portal/notifications",
    surface: "party",
    capability: "notifications.read",
    featureSpecs: ["22-parties-portal"],
    launchStatus: "planned",
    group: "Organization Portal",
  },
  {
    id: "portal-labels",
    path: "/portal/labels",
    surface: "party",
    capability: "shipment_labels.generate",
    featureSpecs: ["22-parties-portal"],
    launchStatus: "planned",
    group: "Organization Portal",
  },
];
