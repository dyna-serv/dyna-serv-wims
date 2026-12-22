import { describe, expect, it } from "vitest";
import { buildAiColumnMappingPrompt, parseAiColumnMappings, type AiMappingSheetInput } from "../ai-column-mapping";

const sheets: AiMappingSheetInput[] = [
  {
    name: "Receiving 2026",
    detectedRole: "incoming_history",
    headers: ["DATE RECEIVED", "MATERIAL REF", "SUPPLIER INVOICE", "QTY"],
    deterministicMappings: [
      { columnIndex: 0, canonicalField: "movement_date" },
      { columnIndex: 1, canonicalField: null },
      { columnIndex: 2, canonicalField: null },
      { columnIndex: 3, canonicalField: "quantity" },
    ],
  },
  {
    name: "Billing Detail",
    detectedRole: "reconciliation_evidence",
    headers: ["Charge Type"],
    deterministicMappings: [{ columnIndex: 0, canonicalField: null }],
  },
];

describe("AI assisted migration column mapping contract", () => {
  it("sends headers and deterministic mapping state without workbook cell values", () => {
    const prompt = buildAiColumnMappingPrompt(sheets);
    expect(prompt).toContain("MATERIAL REF");
    expect(prompt).toContain("deterministicField");
    expect(prompt).not.toContain("KPG");
    expect(prompt).toContain("untrusted data");
  });

  it("uses operator-selected treatment and inventory model as the mapping context", () => {
    const scoped = [{ ...sheets[0], detectedRole: undefined, operatorRole: "master_data" as const, flowType: "trading" as const }];
    const prompt = buildAiColumnMappingPrompt(scoped);
    expect(prompt).toContain('"operatorRole":"master_data"');
    expect(prompt).toContain('"inventoryModel":"trading"');
    expect(prompt).toContain("Operator-selected role and model are authoritative");
    expect(prompt).toContain("supplier code only when the operator explicitly maps it");
  });

  it("accepts only allowlisted fields for unmapped columns and blocks role or target conflicts", () => {
    const response = JSON.stringify({ suggestions: [
      { sheetName: "Receiving 2026", sourceColumnIndex: 1, canonicalField: "item_code", confidence: "high", explanation: "This is a source material identifier." },
      { sheetName: "Receiving 2026", sourceColumnIndex: 2, canonicalField: "commercial_invoice_no", confidence: "medium", explanation: "This identifies the supplier invoice." },
      { sheetName: "Receiving 2026", sourceColumnIndex: 3, canonicalField: "movement_date", confidence: "high", explanation: "Conflicts with the deterministic quantity mapping." },
      { sheetName: "Receiving 2026", sourceColumnIndex: 2, canonicalField: "owner_party", confidence: "high", explanation: "Cannot infer an owner from this header." },
      { sheetName: "Receiving 2026", sourceColumnIndex: 2, canonicalField: "ar_reference_no", confidence: "high", explanation: "Outgoing AR references do not belong on receiving history." },
      { sheetName: "Billing Detail", sourceColumnIndex: 0, canonicalField: "price", confidence: "high", explanation: "Evidence sheets cannot create canonical fields." },
      { sheetName: "Receiving 2026", sourceColumnIndex: 99, canonicalField: "item_code", confidence: "high", explanation: "Out of range." },
    ] });
    expect(parseAiColumnMappings(response, sheets)).toEqual([
      { sheetName: "Receiving 2026", sourceColumnIndex: 1, canonicalField: "item_code", confidence: "high", explanation: "This is a source material identifier." },
      { sheetName: "Receiving 2026", sourceColumnIndex: 2, canonicalField: "commercial_invoice_no", confidence: "medium", explanation: "This identifies the supplier invoice." },
    ]);
  });

  it("returns no suggestions for malformed output or ambiguous duplicate targets", () => {
    expect(parseAiColumnMappings("not json", sheets)).toEqual([]);
    const response = JSON.stringify({ suggestions: [
      { sheetName: "Receiving 2026", sourceColumnIndex: 1, canonicalField: "item_code", confidence: "medium", explanation: "Source item code." },
      { sheetName: "Receiving 2026", sourceColumnIndex: 2, canonicalField: "item_code", confidence: "high", explanation: "Another possible item code." },
    ] });
    expect(parseAiColumnMappings(response, sheets)).toHaveLength(1);
  });
});
