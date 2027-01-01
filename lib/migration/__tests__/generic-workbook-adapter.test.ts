import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { parseMappedWorkbook } from "../generic-workbook-adapter";
import { detectSheetRole, inspectSheetMatrix, modelAwareMappingField } from "../workbook-structure";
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
    sheetNames: ["VMI Stock"], importType: "opening_inventory", organizationPartyId: "party-vmi", flowType: "vmi", profileRole: "opening_snapshot",
    boundary: { kind: "snapshot_cutoff", cutoffDate: "2026-10-09", historyAfterCutoff: false },
    columnMappings: [
      { sourceHeader: "Part", canonicalField: "item_code", required: true },
      { sourceHeader: "Lot", canonicalField: "lot_number", required: true },
      { sourceHeader: "On Hand", canonicalField: "quantity", required: true },
    ],
  },
  {
    sheetNames: ["Trading Out"], importType: "outgoing", organizationPartyId: "party-trading", flowType: "trading", profileRole: "outgoing_history",
    boundary: { kind: "movement_interval", fromDate: "2026-01-01", throughDate: "2026-10-08" },
    columnMappings: [
      { sourceHeader: "Part No", canonicalField: "item_code", required: true },
      { sourceHeader: "Customer", canonicalField: "counterparty", required: true },
      { sourceHeader: "Qty", canonicalField: "quantity", required: true },
      { sourceHeader: "Date", canonicalField: "movement_date", required: true },
    ],
  },
  {
    sheetNames: ["Reference Notes"], importType: "mixed", organizationPartyId: "party-vmi", flowType: "vmi", profileRole: "reconciliation_evidence",
    boundary: { kind: "evidence_only" }, columnMappings: [],
  },
  {
    sheetNames: ["Parties"], importType: "mixed", organizationPartyId: "party-vmi", flowType: "vmi", profileRole: "master_data",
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
      ["item_code", "review"],
      ["lot_number", "high"],
      ["quantity", "high"],
    ]);
  });

  it("reports a workbook sheet containing only formatted blank cells as empty", () => {
    expect(inspectSheetMatrix("Empty", [["", ""], ["", ""]])).toMatchObject({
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

  it("keeps customer, supplier, and WIMS item identifiers mapped to separate fields", () => {
    const structure = inspectSheetMatrix("Items", [
      ["WIMS Item Code", "Customer Item Code", "Supplier Part No", "Description", "CBM per Box"],
      ["W-100", "C-200", "S-300", "Widget", 0.02],
    ]);
    expect(structure.mappingSuggestions.map(({ sourceHeader, canonicalField }) => [sourceHeader, canonicalField])).toEqual([
      ["WIMS Item Code", "item_code"],
      ["Customer Item Code", "customer_item_code"],
      ["Supplier Part No", "supplier_item_code"],
      ["Description", "item_name"],
      ["CBM per Box", "volume_cbm"],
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

  it("maps UBoT inventory, movement, and billing sheets by their actual meaning", () => {
    const items = inspectSheetMatrix("CODES", [
      ["ITEM CODE", "CATEGORY", "DESCRIPTION", "LENGTH (cm)", "WIDTH (cm)", "HEIGHT (cm)", "SPQ (PCS/ROLL)", "NO. BOXES PER PALLET", "VOLUME", "CBM PER BOX", "SPQ METER (FROM ROLL)"],
      ["A-100", "Film", "Film roll", 10, 20, 30, 4, 8, 6000, 0.006, 25],
    ]);
    expect(items.mappingSuggestions.map(({ canonicalField }) => canonicalField)).toEqual([
      "item_code", "category", "item_name", "length_cm", "width_cm", "height_cm", "spq", "boxes_per_pallet", "volume_cm3", "volume_cbm", "spq_meter",
    ]);

    const opening = inspectSheetMatrix("Inventory", [
      ["DESCRIPTION", "CODES", "LOT NO.", "LOCATION", "CUSTOMER", "TOTAL IN", "TOTAL OUT", "PCS ON HAND", "BOXES ON HAND", "CBM OCCUPIED"],
      ["Film roll", "A-100", "LOT-1", "A-01", "Buyer A", 10, 2, 8, 1, 0.006],
    ]);
    expect(opening.mappingSuggestions.map(({ sourceHeader, canonicalField }) => [sourceHeader, canonicalField])).toContainEqual(["CODES", "item_code"]);
    expect(opening.mappingSuggestions.map(({ sourceHeader, canonicalField }) => [sourceHeader, canonicalField])).toContainEqual(["PCS ON HAND", "quantity"]);
    expect(opening.mappingSuggestions.find(({ sourceHeader }) => sourceHeader === "BOXES ON HAND")?.canonicalField).toBeNull();

    const incoming = inspectSheetMatrix("IN", [
      ["DATE IN", "INVOICE REF", "CUSTOMER", "CUSTOMER ITEM CODE", "QTY IN (pcs)", "MFG LOT NO.", "SHIPPING LOT NO.", "LOCATION", "END-CUSTOMER", "NO. OF PALLETS / POSITION USED", "CBM"],
      ["2025-01-02", "I-1", "Buyer A", "A-100", 5, "", "LOT-1", "A-01", "Buyer A", 1, 0.006],
    ]);
    expect(incoming.mappingSuggestions.map(({ sourceHeader, canonicalField }) => [sourceHeader, canonicalField])).toEqual(expect.arrayContaining([
      ["CUSTOMER", "counterparty"], ["CUSTOMER ITEM CODE", "customer_item_code"], ["SHIPPING LOT NO.", "lot_number"], ["LOCATION", "location"],
    ]));
    expect(incoming.mappingSuggestions.find(({ sourceHeader }) => sourceHeader.startsWith("MFG LOT"))?.canonicalField).toBeNull();
    expect(incoming.mappingSuggestions.find(({ sourceHeader }) => sourceHeader.startsWith("NO. OF PALLETS"))?.canonicalField).toBeNull();
    expect(incoming.mappingSuggestions.find(({ sourceHeader }) => sourceHeader === "CBM")?.canonicalField).toBeNull();

    const billing = inspectSheetMatrix("Storage Ledger", [["DATE", "ITEM CODE", "LOT NO.", "CBM ON HAND", "WAREHOUSING RATE"], ["2025-01-02", "A-100", "LOT-1", 2, 0.1]]);
    expect(detectSheetRole("Storage Ledger", billing.headers)).toBe("reconciliation_evidence");
  });

  it("maps varied organization vocabularies from partner, inbound, and outbound sheets", () => {
    const partners = inspectSheetMatrix("Partner Directory", [
      ["Vendor Ref", "Trading Partner", "Partner Type", "Address Line 1"],
      ["V-10", "North Supplier", "supplier", "10 Main Road"],
    ]);
    expect(detectSheetRole("Partner Directory", partners.headers)).toBe("master_data");
    expect(partners.mappingSuggestions.map(({ sourceHeader, canonicalField }) => [sourceHeader, canonicalField])).toEqual([
      ["Vendor Ref", "party_code"], ["Trading Partner", "party_name"], ["Partner Type", "party_role"], ["Address Line 1", "address_1"],
    ]);

    const inbound = inspectSheetMatrix("Inbound Receipts", [
      ["Received On", "Part No.", "Qty Received", "Supplier Ref", "Lot ID", "Storage Location"],
      ["2026-04-10", "PART-100", 8, "V-10", "LOT-8", "A-01"],
    ]);
    expect(detectSheetRole("Inbound Receipts", inbound.headers)).toBe("incoming_history");
    expect(inbound.mappingSuggestions.map(({ canonicalField }) => canonicalField)).toEqual([
      "movement_date", "item_code", "quantity", "counterparty", "lot_number", "location",
    ]);

    const outbound = inspectSheetMatrix("Outbound Dispatch", [
      ["Issued On", "Item Number", "Qty Shipped", "Sold To", "Lot ID", "Storage Location"],
      ["2026-04-11", "PART-100", 3, "C-10", "LOT-8", "A-01"],
    ]);
    expect(detectSheetRole("Outbound Dispatch", outbound.headers)).toBe("outgoing_history");
    expect(outbound.mappingSuggestions.map(({ canonicalField }) => canonicalField)).toEqual([
      "movement_date", "item_code", "quantity", "counterparty", "lot_number", "location",
    ]);
  });

  it("distinguishes historical receipts from opening balances and outbound rows", () => {
    const opening = inspectSheetMatrix("ESD 2026", [
      ["DATE RECEIVED", "Supplier Inv Ref", "Supplier", "END-USER", "CUSTOMER ITEM CODE", "ITEM DESCRIPTION", "BEGINING BALANCE 2026", "OHS 2026", "LOT NO", "LOC", "CBM", "TOTAL CBM"],
      [44939, "INV-1", "V-10", "C-10", "PART-100", "Static dissipative bag", 252, 252, "LOT-1", "A-01", 0.02, 0.02],
    ]);
    expect(detectSheetRole("ESD 2026", opening.headers)).toBe("opening_snapshot");
    expect(modelAwareMappingField("CUSTOMER ITEM CODE", "vmi")).toBe("customer_item_code");
    expect(opening.mappingSuggestions.map(({ sourceHeader, canonicalField }) => [sourceHeader, canonicalField])).toEqual(expect.arrayContaining([
      ["Supplier Inv Ref", "commercial_invoice_no"], ["Supplier", "owner_party"], ["END-USER", "counterparty"],
      ["CUSTOMER ITEM CODE", "customer_item_code"], ["ITEM DESCRIPTION", "item_name"], ["OHS 2026", "quantity"],
      ["LOT NO", "lot_number"], ["LOC", "location"],
    ]));
    expect(opening.mappingSuggestions.find(({ sourceHeader }) => sourceHeader === "DATE RECEIVED")?.canonicalField).toBeNull();

    const outgoing = inspectSheetMatrix("OUT", [
      ["DATE", "END USER", "DR REFERENCE NUMBER", "INVOICE REF", "ITEM CODE", "DESCRIPTION", "QTY OUT", "LOCATION", "SHIPPING LOT", "REMARKS"],
      [46028, "C-10", "WR-1", "AR-1", "PART-100", "Static dissipative bag", 10, "A-01", "LOT-1", ""],
    ]);
    expect(detectSheetRole("OUT", outgoing.headers)).toBe("outgoing_history");
    expect(outgoing.mappingSuggestions.map(({ sourceHeader, canonicalField }) => [sourceHeader, canonicalField])).toEqual(expect.arrayContaining([
      ["END USER", "counterparty"], ["DR REFERENCE NUMBER", "ar_reference_no"], ["INVOICE REF", null], ["QTY OUT", "quantity"], ["SHIPPING LOT", "lot_number"],
    ]));

    for (const header of ["Acknowledgement Receipt No", "Delivery Receipt No"]) {
      const receiptReference = inspectSheetMatrix("Outbound History", [
        ["Date", "Item Code", "Quantity", header],
        ["2026-04-12", "PART-100", 2, "REF-1"],
      ]);
      expect(receiptReference.mappingSuggestions.find(({ sourceHeader }) => sourceHeader === header)?.canonicalField).toBe("ar_reference_no");
    }

    const rejected = inspectSheetMatrix("REJECTHOLD", [
      ["Received Date", "Supplier", "ITEM CODE", "LOT NO", "LOC", "QTY (PCS) on hand"],
      [46024, "V-10", "PART-100", "LOT-2", "RCV", 30],
    ]);
    expect(detectSheetRole("REJECTHOLD", rejected.headers)).toBe("reconciliation_evidence");
  });

  it("tracks the correct duplicate source column using its worksheet index", () => {
    const matrix = [
      ["DATE OUT", "CUSTOMER CODE", "ITEM CODE", "QTY OUT (PCS)", "CUSTOMER CODE"],
      ["2025-01-02", "UBOT", "A-100", 3, "C-01"],
      ["2025-01-03", "UBOT", "A-200", 2, "C-02"],
    ];
    const structure = inspectSheetMatrix("OUT", matrix);
    const customer = structure.mappingSuggestions.find((suggestion) => suggestion.canonicalField === "counterparty");
    expect(customer?.columnIndex).toBe(4);
    expect(structure.sampleRows[0]).toMatchObject({ "CUSTOMER CODE": "UBOT", "CUSTOMER CODE [column 5]": "C-01" });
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

  it("does not infer a required WIMS item code from a Trading DSGC identifier", () => {
    const tradingScope: MigrationSheetScopeInput = {
      ...scopes[1],
      columnMappings: [
        { sourceHeader: "Part No", canonicalField: "supplier_item_code", required: true },
        { sourceHeader: "Part No", canonicalField: "dsgc_item_number", required: true },
        { sourceHeader: "Customer", canonicalField: "counterparty", required: true },
        { sourceHeader: "Qty", canonicalField: "quantity", required: true },
        { sourceHeader: "Date", canonicalField: "movement_date", required: true },
      ],
    };
    const result = parseMappedWorkbook(workbookBuffer(), { profileKey: "generic-mapped-v1", profileVersion: "1", scopes: [tradingScope] });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toContain("Sheet 'Trading Out' must explicitly map required field 'item_code'.");
  });

  it("resolves a generic Customer Item Code only after the operator selects its model", () => {
    expect(modelAwareMappingField("Customer Item Code", "vmi")).toBe("customer_item_code");
    expect(modelAwareMappingField("Customer Item Code", "trading")).toBe("customer_item_code");
    expect(modelAwareMappingField("End-Customer Item Code", "vmi")).toBe("customer_item_code");
    const structure = inspectSheetMatrix("Items", [["Customer Item Code", "Supplier Item Code", "DSGC Part Number"], ["VMI-01", "SUP-01", "DSGC-01"]]);
    expect(structure.mappingSuggestions.map(({ sourceHeader, canonicalField }) => [sourceHeader, canonicalField])).toEqual([
      ["Customer Item Code", "customer_item_code"], ["Supplier Item Code", "supplier_item_code"], ["DSGC Part Number", "dsgc_item_number"],
    ]);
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
