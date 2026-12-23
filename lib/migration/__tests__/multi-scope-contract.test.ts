import { describe, expect, it } from "vitest";
import { migrationProfileRegistry, validateMigrationScopes, reconcileMigrationBoundary, migrationSourceIdentity } from "../multi-scope-contract";

describe("Spec 24 R1/R2/R4/R6 approved multi-scope migration contract", () => {
  it("registers versioned profiles and keeps UBoT as one profile", () => {
    expect(migrationProfileRegistry.get("ubot-vmi-v1")).toMatchObject({ key: "ubot-vmi-v1", version: "1" });
    expect(migrationProfileRegistry.get("generic-mapped-v1")?.supported).toBe(true);
  });

  it("requires an explicit organization, model, role, boundary, and mapping per sheet scope", () => {
    const result = validateMigrationScopes([
      { sheetNames: ["VMI Stock"], importType: "mixed", organizationPartyId: "party-vmi", flowType: "vmi", profileRole: "opening_snapshot", boundary: { kind: "snapshot_cutoff", cutoffDate: "2026-10-09", historyAfterCutoff: false }, columnMappings: [{ sourceHeader: "Item", canonicalField: "item_code", required: true }] },
      { sheetNames: ["Trading Out"], importType: "mixed", organizationPartyId: "party-trading", flowType: "trading", profileRole: "outgoing_history", boundary: { kind: "movement_interval", fromDate: "2026-01-01", throughDate: "2026-10-09" }, columnMappings: [{ sourceHeader: "Part", canonicalField: "item_code", required: true }] },
    ]);
    expect(result.ok).toBe(true);
    expect(validateMigrationScopes([{
      sheetNames: ["Trading Out"], importType: "mixed", organizationPartyId: "party-trading", flowType: "trading",
      profileRole: "outgoing_history", boundary: { kind: "movement_interval", fromDate: "2026-01-01", throughDate: "2026-10-09" },
      columnMappings: [{ sourceHeader: "DSGC Part No", canonicalField: "dsgc_item_number", required: true }],
    }]).ok).toBe(false);
    expect(validateMigrationScopes([{ sheetNames: ["Unknown"], importType: "mixed", organizationPartyId: "", flowType: "vmi", profileRole: "opening_snapshot", boundary: { kind: "evidence_only" }, columnMappings: [] }]).ok).toBe(false);
  });

  it("rejects snapshot/history overlap and creates scope-aware stable row identities", () => {
    expect(reconcileMigrationBoundary({ kind: "snapshot_cutoff", cutoffDate: "2026-10-09", historyAfterCutoff: false }, { kind: "movement_interval", fromDate: "2026-10-01", throughDate: "2026-10-10" }).ok).toBe(false);
    expect(migrationSourceIdentity({ sourceHash: "hash", sheetName: "OUT", rowNumber: 8, organizationPartyId: "party-a", flowType: "trading", profileKey: "generic-mapped-v1", profileVersion: "1" }))
      .not.toBe(migrationSourceIdentity({ sourceHash: "hash", sheetName: "OUT", rowNumber: 8, organizationPartyId: "party-b", flowType: "trading", profileKey: "generic-mapped-v1", profileVersion: "1" }));
  });
});
