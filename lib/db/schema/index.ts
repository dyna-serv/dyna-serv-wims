// Barrel file — re-exports every table module so `lib/db/client.ts` and
// application code import from a single `lib/db/schema` entry point.
//
// Phase 0 scaffolding: every file here is a structural skeleton (id +
// created_at only). Full column definitions land per
// specs/01-core-data-model/design.md once `database-builder` picks up the
// approved 01-core-data-model tasks.md.
export * from "./enums";
export * from "./parties";
export * from "./items";
export * from "./locations";
export * from "./lots";
export * from "./lot_location_balances";
export * from "./commitments";
export * from "./wrr";
export * from "./forex";
export * from "./transactions";
export * from "./audit";
export * from "./pick_lists";
export * from "./rbac";
export * from "./approvals";
export * from "./transfers";
export * from "./inbound-pallet-dispositions";
export * from "./documents";
export * from "./notifications";
export * from "./trading_pricing";
export * from "./vmi_billing";
export * from "./contracts";
export * from "./billing_ledger";
export * from "./inventory_units";
export * from "./migrations";
export * from "./system_settings";
export * from "./receiving_discrepancies";
export * from "./receiving_unexpected_exceptions";
export * from "./compliance_applications";
export * from "./cycle_count";
export * from "./expiry_acknowledgements";
export * from "./pallets";
export * from "./pallet-pick-dispatch";
export * from "./dashboard";
export * from "./receiving_loop";
export * from "./mixed_pallet_receiving";
export * from "./pallet_allocations";
export * from "./pallet_transfer_movements";
export * from "./personal-reminders";
export * from "./system-health-snapshots";
export * from "./assistant-knowledge-vectors";
export * from "./policy_documents";
export * from "./pallet-pick-canonical";
export * from "./outbound-staged-content";
export * from "./pick_cancellation_reconciliations";
export * from "./wrr_creation_drafts";
