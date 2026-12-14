/**
 * Static, generic help content and authenticated route coverage.
 *
 * Authorization is deliberately not implemented here. Consumers must first
 * use the owning route's resolved authorization decision (the shell's
 * existing authorization context for library visibility). This catalog is
 * presentation metadata, not an access-control boundary; copy is not secret.
 */

export type HelpSurface = "floor" | "office" | "shared" | "party";
export type HelpRouteStatus = "active" | "planned" | "alias" | "exception";
export type HelpSurfaceDisposition = "shell" | "print-only" | "shell-less";

export interface ContextDefinition {
  concept: string;
  term: string;
  definition: string;
}

export interface PageGuide {
  id: string;
  title: string;
  purpose: string;
  steps: readonly string[];
  cautions: readonly string[];
  nextAction?: string;
  context: readonly ContextDefinition[];
  /** Any one of these existing capabilities is enough to list this guide. */
  requiredAnyCapabilities: readonly string[];
  /** Conjunctive route guards that cannot be represented by any-of alone. */
  requiredAllCapabilities?: readonly string[];
  /** Additional active-role predicate used by the owning route, if any. */
  requiredActiveRoleKeys?: readonly string[];
  /** Portal guides require at least one resolved organization scope. */
  requiresPartyScope?: boolean;
}

export interface HelpRoute {
  /** Next.js route pattern, e.g. `/items/[itemId]/edit`. */
  pattern: string;
  guideId?: string;
  surface: HelpSurface;
  status: HelpRouteStatus;
  disposition: HelpSurfaceDisposition;
  /** Alias routes resolve directly to their documented destination. */
  aliasTo?: string;
  /** Reason a route has no active on-screen guide. */
  note?: string;
}

const guide = (
  id: string,
  title: string,
  purpose: string,
  steps: readonly string[],
  cautions: readonly string[] = [],
  context: readonly ContextDefinition[] = [],
  nextAction?: string,
  requiredAnyCapabilities: readonly string[] = [],
  requiredAllCapabilities?: readonly string[],
  requiredActiveRoleKeys?: readonly string[],
  requiresPartyScope = false,
): PageGuide => ({ id, title, purpose, steps, cautions, context, nextAction, requiredAnyCapabilities, requiredAllCapabilities, requiredActiveRoleKeys, requiresPartyScope });

export const PAGE_GUIDES: readonly PageGuide[] = [
  guide("home", "Dashboard guide", "Review the operational overview and open a work area.", ["Review the visible summaries and alerts.", "Open the relevant workflow from its navigation entry."], [], [], "Choose the workflow that matches the work you need to do."),
  guide("receiving", "Receiving guide", "Record incoming goods against a receiving record.", ["Open the relevant receiving record.", "Check expected details against the physical goods.", "Use the receiving workflow to record counts and placement."], ["Receiving changes inventory only after the applicable confirmation step."], [{ concept: "wrr", term: "WRR", definition: "Warehouse Receiving Report: the record used to track an incoming delivery." }, { concept: "cipl", term: "CIPL", definition: "Commercial Invoice and Packing List supplied as supporting delivery information." }], "Continue with the next receiving step shown on the page.", ["receiving.view", "receiving.confirm", "receiving.scan"]),
  guide("inventory", "Inventory guide", "Review stock, pick lists, and inventory work queues.", ["Choose the relevant inventory view or queue.", "Review the item, lot, and location details shown.", "Open a record to continue its workflow."], ["Inventory availability and permitted actions depend on the current record and your access."], [
    { concept: "lot", term: "Lot", definition: "A traceable group of stock associated with the same item and lot details." },
    { concept: "fifo", term: "FIFO", definition: "First In, First Out: eligible stock received earliest is prioritized." },
    { concept: "fefo", term: "FEFO", definition: "First Expired, First Out: eligible perishable stock with the earliest expiry is prioritized." },
    { concept: "spq", term: "SPQ", definition: "Standard Pack Quantity: the enrolled number of individual units in one box." },
    { concept: "cbm", term: "CBM", definition: "Cubic metre, a volume unit used to describe an item's or stored inventory's volume." },
    { concept: "available-quantity", term: "Available quantity", definition: "Stock eligible for allocation after existing commitments and stock eligibility rules are applied." },
    { concept: "movement-history", term: "Movement history", definition: "A read-only chronological record of inventory operations, quantities, locations, reference documents, and the recorded person in charge." },
    { concept: "audit-log", term: "Audit log", definition: "A record of who changed system or business data and when. The inventory movement history records stock operations; account and settings changes appear in Settings audit logs." },
    { concept: "movement-type", term: "Movement Type", definition: "The inventory operation recorded for an entry, such as receiving, putaway, picking, or dispatch." },
    { concept: "movement-route", term: "From → To", definition: "The source and destination locations recorded for the movement. Staging appears when no source location is recorded." },
    { concept: "movement-reference", term: "Reference Doc", definition: "The receiving, pick, dispatch, or commercial document linked to this movement, when one is available." },
    { concept: "movement-person", term: "Person in Charge", definition: "The user recorded as performing the movement, or System / Operator when no individual name is recorded." },
    { concept: "movement-quantity", term: "Total Qty", definition: "The movement quantity in individual units. A plus sign adds stock; a minus sign removes it." },
    { concept: "net-range-delta", term: "Net Range Delta", definition: "The signed stock change from matching receiving, putaway, picking, and dispatch movements under the current filters. It is inbound units minus outbound units, shown in boxes and individual units; it is not the current stock balance." },
    { concept: "pack-spq-factor", term: "Pack SPQ Factor", definition: "The enrolled number of individual units in one box, used to convert movement totals between boxes and units." },
  ], "Open the item or queue that needs attention.", ["pick_list.read", "cycle_count.view", "transfer.view", "inspection.perform", "transfer.request"]),
  guide("pick-list", "Pick list guide", "Pick and dispatch items allocated to a pick list.", ["Review the pick list and its item lines.", "Follow the page's picking or dispatch actions.", "Confirm the recorded work when prompted."], ["Do not treat a saved draft as completed dispatch."], [{ concept: "pick-list", term: "Pick list", definition: "A record of items and quantities allocated for a withdrawal." }, { concept: "acknowledgement-receipt", term: "Acknowledgement receipt", definition: "The priced document that records receipt of a completed withdrawal." }], "Use the action shown for the current pick-list state.", ["pick_list.read", "pick_list.execute", "dispatch.execute"]),
  guide("transfers-inspection", "Transfer and inspection guide", "Review inventory transfer and inspection work.", ["Open the relevant transfer or inspection record.", "Review its item, quantity, and location details.", "Use the available action for the current record state."], ["The available action depends on the record's current state and your access."], [{ concept: "inspection", term: "Inspection", definition: "A review of stock condition before it is accepted for the next inventory step." }, { concept: "transfer", term: "Transfer", definition: "A recorded movement of stock between locations." }], "Follow the current record's available action.", ["transfer.view", "transfer.execute", "transfer.request", "inspection.perform", "inspection.resolve"]),
  guide("approvals", "Approvals guide", "Review requests awaiting an authorized decision.", ["Open a request and review its supporting details.", "Use the available decision controls if you are authorized.", "Check the resulting request state."], ["Approval controls are available only to users with the required access."], [{ concept: "approval-queue", term: "Approval queue", definition: "Requests that are waiting for an authorized review or decision." }], "Open the request that needs review.", ["fifo_override.approve"]),
  guide("master-data", "Enrollment and master data guide", "Maintain organization, item, and location records.", ["Choose the record type or tab.", "Review existing details before making changes.", "Save or submit changes using the page controls."], ["Changing a master record may affect workflows that use it."], [{ concept: "party", term: "Organization", definition: "A business entity represented in the warehouse system." }, { concept: "uom", term: "UOM", definition: "Unit of Measure: the unit used to count or describe an item." }], "Open the record type you need to manage.", ["parties.read", "items.read", "locations.read", "parties.manage", "items.manage", "locations.manage"]),
  guide("billing", "Billing and pricing guide", "Review VMI billing and trading pricing information.", ["Choose the relevant billing or pricing area.", "Select the applicable period, contract, or policy.", "Review the displayed values before taking an available action."], ["Displayed billing or pricing values may be read-only when your account lacks write access."], [{ concept: "vmi", term: "VMI", definition: "Vendor-Managed Inventory: stock owned by a vendor and managed at the warehouse." }, { concept: "cbm", term: "CBM", definition: "Cubic metre, a volume unit used in VMI storage calculations." }, { concept: "soa", term: "SOA", definition: "Statement of Account: a summary of charges for a billing period." }, { concept: "trading-margin", term: "Trading margin", definition: "The difference between a trading sale price and its associated cost." }], "Select a billing or pricing record to review.", ["reporting.financial_read"]),
  guide("migration", "Data migration guide", "Import existing data into the system using the migration workflow.", ["Choose the supported import type.", "Review the file requirements and validation results.", "Resolve reported issues before continuing."], ["A successful validation does not by itself confirm that data has been imported."], [
    { concept: "migration", term: "Migration", definition: "A controlled process for bringing existing records into the system." },
    { concept: "validation", term: "Validation", definition: "Checks that imported data follows the required format and rules." },
    { concept: "opening-stock", term: "Opening stock", definition: "The initial on-hand quantity recorded for inventory that existed before WIMS began tracking its movements." },
    { concept: "staging", term: "Staging", definition: "Reads the workbook and prepares records for review. It does not create opening stock; that happens only after approval and confirmation." },
    { concept: "ubot-vmi-snapshot", term: "UBoT VMI snapshot", definition: "The approved legacy workbook snapshot for vendor-owned inventory. Review its imported rows and exceptions before confirming the opening stock." },
  ], "Follow the status and next action shown by the migration workflow.", [], ["parties.manage", "items.manage", "locations.manage"], ["administrator"]),
  guide("documents", "Documents guide", "Find and review documents available to your account.", ["Browse or filter the available documents.", "Open the document you need.", "Use the document's available viewing or download action."], [], [{ concept: "generated-document", term: "Generated document", definition: "A document created by the system from recorded workflow data." }], "Open the document relevant to your task.", ["documents.read"]),
  guide("reports", "Reports guide", "Review operational or financial reports available to you.", ["Choose the report and reporting period.", "Review the filters and displayed results.", "Use an available export action if needed."], ["Financial report access is permission controlled."], [{ concept: "reporting-period", term: "Reporting period", definition: "The date range covered by the report." }], "Choose a report to review.", ["reporting.read", "reporting.financial_read"]),
  guide("profile", "Profile guide", "Review your own profile information and available help.", ["Review the profile sections.", "Use the section links to move to the information you need."], [], [], "Open Help Guide to browse available workflow guides."),
  guide("settings", "Settings guide", "Review account and organization settings available to you.", ["Choose a settings section.", "Review the current values.", "Save changes only when the page confirms the action is available."], ["Some settings are limited to authorized administrators."], [], "Open the settings section you need.", ["settings.manage", "access_assignments.grant", "access_assignments.revoke", "settings.security_manage", "users.read"]),
  guide("sync", "Sync guide", "Review synchronization status and any pending offline work.", ["Review the current connection and sync status.", "Follow any action or issue shown on the page."], ["A queued change is not confirmed as synchronized until the system reports completion."], [{ concept: "sync-queue", term: "Pending sync", definition: "Work saved on this device that has not yet been confirmed by the server." }]),
  guide("portal", "Organization portal guide", "Review portal information available to your organization.", ["Choose an available portal area.", "Review the records shown for your organization.", "Use the available action for the selected record."], ["Portal content is scoped to the organization and permissions resolved for your session."], [], undefined, ["reporting.read", "pick_list.read", "documents.read", "notifications.read"], undefined, undefined, true),
  guide("design-system", "Design system guide", "Review the interface components and their documented behavior.", ["Browse the component examples.", "Use the examples to understand available interface patterns."] , [], [{ concept: "tooltip", term: "Tooltip", definition: "A short explanation attached to an interface control or term." }]),
];

const R = (pattern: string, guideId: string, surface: HelpSurface = "office", disposition: HelpSurfaceDisposition = "shell"): HelpRoute => ({ pattern, guideId, surface, status: "active", disposition });
const X = (pattern: string, guideId: string, surface: HelpSurface = "office"): HelpRoute => ({ pattern, guideId, surface, status: "exception", disposition: "print-only", note: "Standalone print/receipt surface; omit guide control from printed output." });

/** Inventory reconciled from all 77 authenticated page files on 2026-12-14. */
export const HELP_ROUTES: readonly HelpRoute[] = [
  R("/", "home", "shared"), R("/dashboard", "home", "shared"), R("/receiving", "receiving", "shared"), R("/receiving/new", "receiving", "floor"), R("/receiving/[wrrId]", "receiving", "shared"), R("/receiving/[wrrId]/edit", "receiving"), R("/receiving/[wrrId]/pre-alert", "receiving"), R("/receiving/[wrrId]/receive", "receiving", "floor"), R("/receiving/[wrrId]/receive/pallet/new", "receiving", "floor"), R("/receiving/[wrrId]/receive/pallet/[draftId]/place", "receiving", "floor"), R("/receiving/[wrrId]/receive/pallet/[draftId]/split", "receiving", "floor"), R("/receiving/[wrrId]/receive/pallet/[draftId]/label", "receiving", "floor"), X("/receiving/[wrrId]/print", "receiving"), X("/receiving/[wrrId]/receipt", "receiving"),
  R("/inventory", "inventory", "shared"), R("/pick-lists", "pick-list", "shared"), R("/pick-lists/[pickListId]/edit", "pick-list"), R("/pick-lists/[pickListId]/pick", "pick-list", "floor"), R("/pick-lists/[pickListId]/dispatch", "pick-list", "floor"), X("/pick-lists/[pickListId]/print", "pick-list"), X("/pick-lists/[pickListId]/receipt", "pick-list"), R("/outgoing", "pick-list", "shared"),
  R("/transfers/new", "transfers-inspection", "floor"), R("/transfers/[transferId]", "transfers-inspection", "shared"), R("/transfers/[transferId]/execute", "transfers-inspection", "floor"), R("/transfers/[transferId]/inspect", "transfers-inspection"), R("/inspection/[id]", "transfers-inspection"),
  { pattern: "/transfers", guideId: "inventory", surface: "shared", status: "alias", disposition: "shell", aliasTo: "/inventory?tab=inspection", note: "Redirect alias to the Inventory inspection queue." }, { pattern: "/inspection", guideId: "inventory", surface: "shared", status: "alias", disposition: "shell", aliasTo: "/inventory?tab=inspection", note: "Redirect alias to the Inventory inspection queue." },
  R("/approvals", "approvals", "shared"), R("/approvals/[approvalId]", "approvals"), R("/enrollment", "master-data", "shared"), R("/master-data/parties", "master-data"), R("/master-data/parties/new", "master-data"), R("/master-data/parties/[partyId]", "master-data"), R("/master-data/parties/[partyId]/edit", "master-data"), R("/master-data/items", "master-data"), R("/master-data/items/new", "master-data"), R("/master-data/items/import", "migration"), R("/master-data/items/[itemId]", "master-data"), R("/master-data/items/[itemId]/edit", "master-data"), R("/master-data/locations", "master-data"), R("/master-data/locations/new", "master-data"), R("/master-data/locations/bulk", "master-data"), R("/master-data/locations/[locationId]", "master-data"), R("/master-data/locations/[locationId]/edit", "master-data"),
  R("/billing", "billing"), R("/billing-pricing", "billing"), R("/billing-pricing/vmi", "billing"), R("/billing-pricing/vmi/contracts", "billing"), R("/billing-pricing/vmi/periods", "billing"), R("/billing-pricing/vmi/periods/[periodId]", "billing"), R("/billing-pricing/vmi/permits/[partyId]", "billing"), R("/billing-pricing/trading/policies", "billing"), R("/billing-pricing/contracts", "billing"), R("/billing-pricing/contracts/new", "billing"), R("/billing-pricing/contracts/[id]", "billing"), R("/billing-pricing/contracts/[id]/rules/new", "billing"), R("/billing-pricing/soa", "billing"), R("/billing-pricing/soa/[id]", "billing"), R("/migration", "migration"), R("/migration/success", "migration"),
  R("/documents", "documents", "shared"), R("/reports", "reports", "shared"), R("/profile", "profile", "shared"), R("/settings", "settings", "shared"), R("/settings/team", "settings"), R("/settings/general", "settings"), R("/settings/security", "settings"), R("/sync", "sync", "shared"), R("/design-system", "design-system"),
  R("/portal", "portal", "party"), R("/portal/inventory", "portal", "party"), R("/portal/orders", "portal", "party"), R("/portal/documents", "portal", "party"),
  { pattern: "/portal/notifications", surface: "party", status: "planned", disposition: "shell-less", note: "Planned route; no active workflow guide until its route contract exists." },
  { pattern: "/portal/labels", surface: "party", status: "planned", disposition: "shell-less", note: "Planned route; no active workflow guide until its route contract exists." },
];

export const PLANNED_HELP_ROUTES: readonly HelpRoute[] = [
  { pattern: "/portal/notifications", surface: "party", status: "planned", disposition: "shell-less", note: "Future route; no active instructions." },
  { pattern: "/portal/labels", surface: "party", status: "planned", disposition: "shell-less", note: "Future route; no active instructions." },
];

export function getPageGuide(id: string): PageGuide | undefined {
  return PAGE_GUIDES.find((entry) => entry.id === id);
}

/** Return the canonical definition used by inline help and the page guide. */
export function getContextDefinition(guideId: string, concept: string): ContextDefinition | undefined {
  return getPageGuide(guideId)?.context.find((entry) => entry.concept === concept);
}
