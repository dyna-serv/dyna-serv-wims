import { describe, expect, it } from "vitest";
import { findDuplicateSourceRows } from "../duplicate-source-rows";

describe("migration duplicate detection", () => {
  it("allows one item code to be explicitly associated with multiple organizations", () => {
    const duplicates = findDuplicateSourceRows([
      { sheetName: "PH items", sourceRowNumber: 2, organizationPartyId: "ph", flowType: "vmi", profileRole: "master_data", normalizedData: { item_code: "W-100", item_name: "Widget" } },
      { sheetName: "HK items", sourceRowNumber: 2, organizationPartyId: "hk", flowType: "vmi", profileRole: "master_data", normalizedData: { item_code: "W-100", item_name: "Widget" } },
    ]);
    expect(duplicates.size).toBe(0);
  });

  it("flags a repeated item code within the same organization and model", () => {
    const duplicates = findDuplicateSourceRows([
      { sheetName: "Items", sourceRowNumber: 2, organizationPartyId: "ph", flowType: "vmi", profileRole: "master_data", normalizedData: { item_code: "W-100" } },
      { sheetName: "Items", sourceRowNumber: 3, organizationPartyId: "ph", flowType: "vmi", profileRole: "master_data", normalizedData: { item_code: "w-100" } },
    ]);
    expect([...duplicates]).toEqual(["Items:3"]);
  });

  it("keeps organization codes globally unique within the source workbook", () => {
    const duplicates = findDuplicateSourceRows([
      { sheetName: "Organizations", sourceRowNumber: 2, organizationPartyId: null, flowType: null, profileRole: "master_data", normalizedData: { party_code: "ORG-1" } },
      { sheetName: "Organizations", sourceRowNumber: 3, organizationPartyId: null, flowType: null, profileRole: "master_data", normalizedData: { party_code: "org-1" } },
    ]);
    expect([...duplicates]).toEqual(["Organizations:3"]);
  });
});
