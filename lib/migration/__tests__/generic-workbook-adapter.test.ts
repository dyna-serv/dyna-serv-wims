import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { parseMappedWorkbook } from "../generic-workbook-adapter";
import { inspectSheetMatrix } from "../workbook-structure";
import type { MigrationSheetScopeInput } from "../types";

function workbookBuffer(): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Part", "Lot", "On Hand"],
    ["ITEM-01", "LOT-A", 12],
  ]), "VMI Stock");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Part No", "Customer", "Qty", "Date"],
    ["ITEM-02", "Buyer A", 4, 46303],
  ]), "Trading Out");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Comment", "Amount"],
    ["Legacy note", 99],
  ]), "Reference Notes");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Code", "Name", "Role"],
    ["SUP-01", "Supplier One", "supplier"],
  ]), "Parties");
  return Buffer.from(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
}

const scopes: MigrationSheetScopeInput[] = [
  {
    sheetNames: ["VMI Stock"], organizationPartyId: "party-vmi", flowType: "vmi", profileRole: "opening_snapshot",
    boundary: { kind: "snapshot_cutoff", cutoffDate: "2026-10-09", historyAfterCutoff: false },
    columnMappings: [
      { sourceHeader: "Part", canonicalField: "item_code", required: true },
      { sourceHeader: "Lot", canonicalField: "lot_number", required: true },
      { sourceHeader: "On Hand", canonicalField: "quantity", required: true },
    ],
  },
  {
    sheetNames: ["Trading Out"], organizationPartyId: "party-trading", flowType: "trading", profileRole: "outgoing_history",
    boundary: { kind: "movement_interval", fromDate: "2026-01-01", throughDate: "2026-10-08" },
    columnMappings: [
      { sourceHeader: "Part No", canonicalField: "item_code", required: true },
      { sourceHeader: "Customer", canonicalField: "counterparty", required: true },
      { sourceHeader: "Qty", canonicalField: "quantity", required: true },
      { sourceHeader: "Date", canonicalField: "movement_date", required: true },
    ],
  },
  {
    sheetNames: ["Reference Notes"], organizationPartyId: "party-vmi", flowType: "vmi", profileRole: "reconciliation_evidence",
    boundary: { kind: "evidence_only" }, columnMappings: [],
  },
  {
    sheetNames: ["Parties"], organizationPartyId: "party-vmi", flowType: "vmi", profileRole: "master_data",
    boundary: { kind: "evidence_only" }, columnMappings: [
      { sourceHeader: "Code", canonicalField: "party_code", required: true },
      { sourceHeader: "Name", canonicalField: "party_name", required: true },
      { sourceHeader: "Role", canonicalField: "party_role", required: true },
    ],
  },
];

describe("Spec 24 R2/R3/R4 generic mapped workbook adapter", () => {
  it("finds a header row below title and blank rows, then suggests safe field mappings", () => {
    const structure = inspectSheetMatrix("Opening Stock", [
      ["UBoT Inventory Export", "", ""],
      ["Exported 9 October", "", ""],
      ["Part Number", "Lot No.", "On Hand Qty"],
      ["ITEM-01", "LOT-A", 12],
    ]);
    expect(structure.headerRowNumber).toBe(3);
    expect(structure.rowCount).toBe(1);
    expect(structure.sampleRows[0]).toEqual({
      "Part Number": "ITEM-01",
      "Lot No.": "LOT-A",
      "On Hand Qty": "12",
    });
    expect(structure.mappingSuggestions.map((suggestion) => [suggestion.canonicalField, suggestion.confidence])).toEqual([
      ["item_code", "high"],
      ["lot_number", "high"],
      ["quantity", "high"],
    ]);
  });

  it("reports a workbook sheet containing only formatted blank cells as empty", () => {
    expect(inspectSheetMatrix("Empty", [["", ""], ["", ""]])).toEqual({
      headerRowNumber: 0,
      headers: [],
      rowCount: 0,
      sampleRows: [],
      mappingSuggestions: [],
    });
  });

  it("infers familiar ERP variations without manual field selection", () => {
    const structure = inspectSheetMatrix("Dispatch History", [
      ["Item Ref", "Batch No", "Total Qty", "Posting Date", "Customer Name"],
      ["P-1001", "B-9", 24, "2026-10-09", "Buyer A"],
    ]);
    expect(structure.mappingSuggestions.map(({ sourceHeader, canonicalField }) => [sourceHeader, canonicalField])).toEqual([
      ["Item Ref", "item_code"],
      ["Batch No", "lot_number"],
      ["Total Qty", "quantity"],
      ["Posting Date", "movement_date"],
      ["Customer Name", "counterparty"],
    ]);
  });

  it("uses sheet context and abbreviations to map item master exports accurately", () => {
    const structure = inspectSheetMatrix("Items", [
      ["Item #", "Item Descr.", "U/M", "Units/Carton", "CBM/Unit", "Current Stock"],
      ["P-1001", "Steel bolt", "PCS", 20, 0.004, 100],
    ]);
    expect(structure.mappingSuggestions.map(({ sourceHeader, canonicalField }) => [sourceHeader, canonicalField])).toEqual([
      ["Item #", "item_code"],
      ["Item Descr.", "item_name"],
      ["U/M", "uom"],
      ["Units/Carton", "spq"],
      ["CBM/Unit", "volume_cbm"],
      ["Current Stock", "quantity"],
    ]);
  });

  it("maps supplier codes to opening-stock ownership and customer codes to movement counterparties", () => {
    const opening = inspectSheetMatrix("Opening Stock", [
      ["Item Code", "Supplier Code", "Lot No", "Storage Bin", "On Hand Qty"],
      ["P-1001", "SUP-01", "LOT-9", "A-01", 20],
    ]);
    const movement = inspectSheetMatrix("Dispatch History", [
      ["Item Code", "Customer ID", "Lot No", "Qty", "Transaction Date"],
      ["P-1001", "CUS-01", "LOT-9", 5, "2026-10-09"],
    ]);
    expect(opening.mappingSuggestions.map(({ sourceHeader, canonicalField }) => [sourceHeader, canonicalField])).toContainEqual(["Supplier Code", "owner_party"]);
    expect(movement.mappingSuggestions.map(({ sourceHeader, canonicalField }) => [sourceHeader, canonicalField])).toContainEqual(["Customer ID", "counterparty"]);
  });

  it("uses sample shapes for generic item and stock columns without guessing bare monetary numbers", () => {
    const structure = inspectSheetMatrix("Opening Stock", [
      ["Item", "Stock", "Total Value"],
      ["P-1001", 20, 1250],
      ["P-1002", 15, 910],
    ]);
    expect(structure.mappingSuggestions.map(({ sourceHeader, canonicalField }) => [sourceHeader, canonicalField])).toEqual([
      ["Item", "item_code"],
      ["Stock", "quantity"],
      ["Total Value", null],
    ]);
  });

  it("normalizes camel-case and common ERP abbreviations before matching", () => {
    const structure = inspectSheetMatrix("OpeningSnapshot", [
      ["ItemCode", "LotNo", "OnHandQty", "TransactionDate"],
      ["P-1001", "LOT-9", 20, "2026-10-09"],
    ]);
    expect(structure.mappingSuggestions.map(({ sourceHeader, canonicalField }) => [sourceHeader, canonicalField])).toEqual([
      ["ItemCode", "item_code"],
      ["LotNo", "lot_number"],
      ["OnHandQty", "quantity"],
      ["TransactionDate", "movement_date"],
    ]);
  });

  it("applies explicit sheet roles, column mappings, and distinct organization/model scope", () => {
    const result = parseMappedWorkbook(workbookBuffer(), { profileKey: "generic-mapped-v1", profileVersion: "1", scopes });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ sheetName: "VMI Stock", profileRole: "opening_snapshot", organizationPartyId: "party-vmi", flowType: "vmi", normalizedData: expect.objectContaining({ item_code: "ITEM-01", lot_number: "LOT-A", quantity: 12 }) }),
      expect.objectContaining({ sheetName: "Trading Out", profileRole: "outgoing_history", organizationPartyId: "party-trading", flowType: "trading", normalizedData: expect.objectContaining({ item_code: "ITEM-02", counterparty: "Buyer A", quantity: 4, movement_date: "2026-10-08" }) }),
      expect.objectContaining({ sheetName: "Reference Notes", profileRole: "reconciliation_evidence", status: "evidence_only", organizationPartyId: "party-vmi", flowType: "vmi" }),
    ]));
  });

  it("rejects ambiguous or required column mappings without silently choosing a header", () => {
    const result = parseMappedWorkbook(workbookBuffer(), {
      profileKey: "generic-mapped-v1", profileVersion: "1",
      scopes: [{ ...scopes[0], columnMappings: [
        { sourceHeader: "Part", canonicalField: "item_code", required: true },
        { sourceHeader: "Part", canonicalField: "item_code", required: true },
      ] }],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join(" ")).toMatch(/ambiguous|duplicate|required/i);
  });

  it("accepts explicitly mapped party master data without requiring inventory quantity", () => {
    const result = parseMappedWorkbook(workbookBuffer(), { profileKey: "generic-mapped-v1", profileVersion: "1", scopes });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toContainEqual(expect.objectContaining({ sheetName: "Parties", profileRole: "master_data", status: "ready", normalizedData: { party_code: "SUP-01", party_name: "Supplier One", party_role: "supplier" } }));
  });
});
