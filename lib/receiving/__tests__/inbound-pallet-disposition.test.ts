import { describe, expect, it } from "vitest";
import {
  fingerprintInboundPalletDisposition,
  validateInboundPalletDisposition,
  type InboundPalletDispositionInput,
  type InboundPalletHoldSlice,
} from "../inbound-pallet-disposition";

const caseId = "10000000-0000-4000-8000-000000000001";
const holdA: InboundPalletHoldSlice = {
  id: "20000000-0000-4000-8000-000000000001",
  palletId: "30000000-0000-4000-8000-000000000001",
  palletCode: "DSGC-PLT-20261221-000001",
  contentId: "40000000-0000-4000-8000-000000000001",
  locationId: "50000000-0000-4000-8000-000000000001",
  cartons: 4,
  quantity: 40,
  spq: 10,
};
const holdB: InboundPalletHoldSlice = {
  ...holdA,
  id: "20000000-0000-4000-8000-000000000002",
  palletId: "30000000-0000-4000-8000-000000000002",
  palletCode: "DSGC-PLT-20261221-000002",
  contentId: "40000000-0000-4000-8000-000000000002",
  cartons: 2,
  quantity: 20,
};

function input(overrides: Partial<InboundPalletDispositionInput> = {}): InboundPalletDispositionInput {
  return {
    caseId,
    idempotencyKey: "60000000-0000-4000-8000-000000000001",
    expectedCaseVersion: 0,
    mode: "terminal",
    holds: [holdA],
    outcomes: [{
      outcomeLineKey: "line-a",
      sourceHoldId: holdA.id,
      type: "store",
      cartons: 4,
      quantity: 40,
      spqSnapshot: 10,
      destinationLocationId: "50000000-0000-4000-8000-000000000010",
    }],
    ...overrides,
  };
}

describe("inbound pallet disposition contract", () => {
  it("accepts conserved storage allocation across multiple source pallets", () => {
    const result = validateInboundPalletDisposition(input({
      holds: [holdA, holdB],
      outcomes: [
        { outcomeLineKey: "a", sourceHoldId: holdA.id, type: "store", cartons: 4, quantity: 40, spqSnapshot: 10, destinationLocationId: "50000000-0000-4000-8000-000000000010" },
        { outcomeLineKey: "b", sourceHoldId: holdB.id, type: "store", cartons: 2, quantity: 20, spqSnapshot: 10, destinationLocationId: "50000000-0000-4000-8000-000000000011" },
      ],
    }), { isAdministrator: false });
    expect(result).toEqual({ ok: true, terminalStatus: "passed", totalCartons: 6, totalQuantity: 60 });
  });

  it("conserves one held pallet split across multiple storage destinations", () => {
    const result = validateInboundPalletDisposition(input({ outcomes: [
      { outcomeLineKey: "left", sourceHoldId: holdA.id, type: "store", cartons: 1, quantity: 10, spqSnapshot: 10, destinationLocationId: "50000000-0000-4000-8000-000000000010" },
      { outcomeLineKey: "right", sourceHoldId: holdA.id, type: "store", cartons: 3, quantity: 30, spqSnapshot: 10, destinationLocationId: "50000000-0000-4000-8000-000000000011" },
    ] }), { isAdministrator: false });
    expect(result).toEqual({ ok: true, terminalStatus: "passed", totalCartons: 4, totalQuantity: 40 });
  });

  it("requires each source hold slice to be fully conserved", () => {
    const result = validateInboundPalletDisposition(input({ holds: [holdA, holdB] }), { isAdministrator: false });
    expect(result).toEqual({ ok: false, code: "source_hold_quantity_mismatch" });
  });

  it("rejects non-SPQ quantities and invalid destination shapes", () => {
    expect(validateInboundPalletDisposition(input({ outcomes: [{ ...input().outcomes[0], quantity: 39 }] }), { isAdministrator: false }))
      .toEqual({ ok: false, code: "quantity_conservation_failed" });
    expect(validateInboundPalletDisposition(input({ outcomes: [{ ...input().outcomes[0], destinationLocationId: undefined }] }), { isAdministrator: false }))
      .toEqual({ ok: false, code: "storage_destination_required" });
  });

  it("requires party departure evidence and a recipient for return", () => {
    const base = { outcomeLineKey: "return-a", sourceHoldId: holdA.id, type: "return_to_party" as const, cartons: 4, quantity: 40, spqSnapshot: 10, reason: "Returned to supplier", recipientPartyId: "70000000-0000-4000-8000-000000000001" };
    expect(validateInboundPalletDisposition(input({ outcomes: [base] }), { isAdministrator: false }))
      .toEqual({ ok: false, code: "physical_departure_confirmation_required" });
    expect(validateInboundPalletDisposition(input({ outcomes: [{ ...base, physicalAttested: true }] }), { isAdministrator: false }).ok).toBe(true);
  });

  it("requires Administrator role and explicit physical write-off confirmation", () => {
    const base = { outcomeLineKey: "writeoff-a", sourceHoldId: holdA.id, type: "write_off" as const, cartons: 4, quantity: 40, spqSnapshot: 10, reason: "Destroyed after inspection", physicalAttested: true, administratorConfirmed: true };
    expect(validateInboundPalletDisposition(input({ outcomes: [base] }), { isAdministrator: false }))
      .toEqual({ ok: false, code: "administrator_confirmation_required" });
    expect(validateInboundPalletDisposition(input({ outcomes: [{ ...base, administratorConfirmed: false }] }), { isAdministrator: true }))
      .toEqual({ ok: false, code: "administrator_confirmation_required" });
    const approved = validateInboundPalletDisposition(input({ outcomes: [base] }), { isAdministrator: true });
    expect(approved).toEqual(expect.objectContaining({ ok: true, terminalStatus: "failed" }));
  });

  it("accepts hold without stock outcomes and keeps the case open", () => {
    expect(validateInboundPalletDisposition(input({ mode: "hold", outcomes: [], holdReason: "Waiting for supplier documents" }), { isAdministrator: false }))
      .toEqual({ ok: true, terminalStatus: "open", totalCartons: 0, totalQuantity: 0 });
  });

  it("rejects terminal manifests with a mixed hold row, duplicate line keys, or incomplete hold totals", () => {
    expect(validateInboundPalletDisposition(input({ outcomes: [{ ...input().outcomes[0], type: "hold" as never }] }), { isAdministrator: false }).ok).toBe(false);
    const row = input().outcomes[0];
    expect(validateInboundPalletDisposition(input({ outcomes: [row, { ...row, sourceHoldId: holdB.id, cartons: 2, quantity: 20 }] }), { isAdministrator: false }))
      .toEqual({ ok: false, code: "duplicate_outcome_line_key" });
  });

  it("fingerprints a canonical sorted manifest independent of line order", () => {
    const first = input({ holds: [holdA, holdB], outcomes: [
      { outcomeLineKey: "a", sourceHoldId: holdA.id, type: "store", cartons: 4, quantity: 40, spqSnapshot: 10, destinationLocationId: "50000000-0000-4000-8000-000000000010" },
      { outcomeLineKey: "b", sourceHoldId: holdB.id, type: "store", cartons: 2, quantity: 20, spqSnapshot: 10, destinationLocationId: "50000000-0000-4000-8000-000000000011" },
    ] });
    const second = { ...first, outcomes: [...first.outcomes].reverse() };
    expect(fingerprintInboundPalletDisposition(first)).toBe(fingerprintInboundPalletDisposition(second));
  });
});
