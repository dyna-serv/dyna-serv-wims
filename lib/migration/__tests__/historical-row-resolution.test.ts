import { describe, expect, it } from "vitest";
import { resolveHistoricalRow } from "../historical-row-resolution";

const candidates = {
  items: [{ id: "i1", value: { code: "IT-1" } }],
  lots: [{ id: "l1", value: { lotNumber: "LOT-1", itemId: "i1", flowType: "vmi" as const, ownerPartyId: "p1" } }],
  locations: [{ id: "loc1", value: { label: "A-01" } }],
  owners: [{ id: "p1", value: { name: "Owner Ltd" } }],
  counterparties: [{ id: "p2", value: { name: "Customer Ltd" } }],
};
const base = { profileRole: "incoming_history" as const, flowType: "vmi" as const, values: { item_code: "IT-1", lot_number: "LOT-1", location: "A-01", quantity: "5", movement_date: "2025-04-03", owner_party: "Owner Ltd", counterparty: "Customer Ltd" } };

describe("historical row resolution", () => {
  it("resolves exact item, lot, location, owner, counterparty and incoming semantics", () => {
    const result = resolveHistoricalRow(base, candidates);
    expect(result).toMatchObject({ ok: true, value: { itemId: "i1", lotId: "l1", locationId: "loc1", quantity: 5, movementDate: "2025-04-03", movementType: "receiving", ownerPartyId: "p1", counterpartyPartyId: "p2" } });
  });
  it("rejects missing, ambiguous, invalid, and role-inconsistent facts", () => {
    const result = resolveHistoricalRow({ ...base, values: { ...base.values, item_code: "IT", quantity: "0", movement_date: "2025-02-30", location: "a-01" } }, { ...candidates, locations: [...candidates.locations, { id: "loc2", value: { label: "A-01" } }] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.map((issue) => issue.field)).toEqual(expect.arrayContaining(["item_code", "quantity", "movement_date", "location"]));
  });
  it("does not assume the organization scope is the VMI owner", () => {
    const result = resolveHistoricalRow({ ...base, values: { ...base.values, owner_party: "" } }, candidates);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.some((issue) => issue.field === "owner_party" && issue.code === "missing")).toBe(true);
  });
  it("assigns distinct opening, incoming and outgoing transaction semantics", () => {
    const opening = resolveHistoricalRow({ ...base, profileRole: "opening_snapshot" }, candidates);
    const outgoing = resolveHistoricalRow({ ...base, profileRole: "outgoing_history" }, candidates);
    expect(opening.ok && opening.value.movementType).toBe("inventory_reconciliation");
    expect(outgoing.ok && outgoing.value.movementType).toBe("pick");
  });
  it("retains incoming supplier invoice references and outgoing AR references", () => {
    const incoming = resolveHistoricalRow({ ...base, values: { ...base.values, commercial_invoice_no: "SUP-INV-100" } }, candidates);
    const outgoing = resolveHistoricalRow({ ...base, profileRole: "outgoing_history", values: { ...base.values, ar_reference_no: "AR-200" } }, candidates);
    expect(incoming.ok && incoming.value.commercialInvoiceNo).toBe("SUP-INV-100");
    expect(incoming.ok && incoming.value.arReferenceNo).toBeNull();
    expect(outgoing.ok && outgoing.value.arReferenceNo).toBe("AR-200");
    expect(outgoing.ok && outgoing.value.commercialInvoiceNo).toBeNull();
  });
});
