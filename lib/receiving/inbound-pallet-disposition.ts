import { createHash } from "node:crypto";

export type InboundDispositionOutcomeType = "store" | "return_to_party" | "write_off";

export type InboundPalletHoldSlice = {
  id: string;
  palletId: string;
  palletCode: string;
  contentId: string;
  locationId: string;
  locationLabel?: string;
  cartons: number;
  quantity: number;
  spq: number;
};

export type InboundPalletDispositionOutcome = {
  outcomeLineKey: string;
  sourceHoldId: string;
  type: InboundDispositionOutcomeType;
  cartons: number;
  quantity: number;
  spqSnapshot: number;
  destinationLocationId?: string;
  recipientPartyId?: string;
  reason?: string;
  physicalAttested?: boolean;
  administratorConfirmed?: boolean;
};

export type InboundPalletDispositionInput = {
  caseId: string;
  idempotencyKey: string;
  expectedCaseVersion: number;
  mode: "hold" | "terminal";
  holds: InboundPalletHoldSlice[];
  outcomes: InboundPalletDispositionOutcome[];
  holdReason?: string;
};

export type InboundPalletDispositionResult =
  | { ok: true; terminalStatus: "open" | "passed" | "failed"; totalCartons: number; totalQuantity: number }
  | { ok: false; code:
      | "invalid_input"
      | "invalid_hold_manifest"
      | "invalid_outcome_manifest"
      | "duplicate_outcome_line_key"
      | "unknown_source_hold"
      | "quantity_conservation_failed"
      | "source_hold_quantity_mismatch"
      | "storage_destination_required"
      | "return_recipient_required"
      | "physical_departure_confirmation_required"
      | "administrator_confirmation_required"
      | "disposition_reason_required" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function positiveInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function nonblank(value: string | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export function validateInboundPalletDisposition(
  input: InboundPalletDispositionInput,
  options: { isAdministrator: boolean },
): InboundPalletDispositionResult {
  if (!input || !UUID_RE.test(input.caseId) || !UUID_RE.test(input.idempotencyKey)
    || !Number.isSafeInteger(input.expectedCaseVersion) || input.expectedCaseVersion < 0
    || !Array.isArray(input.holds) || !Array.isArray(input.outcomes)
    || !["hold", "terminal"].includes(input.mode)) {
    return { ok: false, code: "invalid_input" };
  }

  if (input.holds.length === 0 || input.holds.some((hold) =>
    !UUID_RE.test(hold.id) || !UUID_RE.test(hold.palletId) || !UUID_RE.test(hold.contentId)
    || !UUID_RE.test(hold.locationId) || !positiveInteger(hold.cartons)
    || !positiveInteger(hold.spq) || hold.quantity !== hold.cartons * hold.spq
  ) || new Set(input.holds.map((hold) => hold.id)).size !== input.holds.length) {
    return { ok: false, code: "invalid_hold_manifest" };
  }

  if (input.mode === "hold") {
    if (input.outcomes.length !== 0) return { ok: false, code: "invalid_outcome_manifest" };
    if (!nonblank(input.holdReason)) return { ok: false, code: "disposition_reason_required" };
    return { ok: true, terminalStatus: "open", totalCartons: 0, totalQuantity: 0 };
  }

  if (input.outcomes.length === 0) return { ok: false, code: "invalid_outcome_manifest" };
  const lineKeys = input.outcomes.map((outcome) => outcome.outcomeLineKey);
  if (lineKeys.some((key) => !nonblank(key) || key.length > 120)
    || new Set(lineKeys).size !== lineKeys.length) {
    return { ok: false, code: "duplicate_outcome_line_key" };
  }

  const holdById = new Map(input.holds.map((hold) => [hold.id, hold]));
  const consumed = new Map<string, { cartons: number; quantity: number }>();
  let totalCartons = 0;
  let totalQuantity = 0;
  let hasNonStoreOutcome = false;
  for (const outcome of input.outcomes) {
    const source = holdById.get(outcome.sourceHoldId);
    if (!source) return { ok: false, code: "unknown_source_hold" };
    if (!positiveInteger(outcome.cartons) || !positiveInteger(outcome.spqSnapshot)
      || outcome.quantity !== outcome.cartons * outcome.spqSnapshot
      || outcome.spqSnapshot !== source.spq) {
      return { ok: false, code: "quantity_conservation_failed" };
    }
    if (outcome.type === "store" && !UUID_RE.test(outcome.destinationLocationId ?? "")) {
      return { ok: false, code: "storage_destination_required" };
    }
    if (outcome.type === "return_to_party") {
      if (!UUID_RE.test(outcome.recipientPartyId ?? "")) return { ok: false, code: "return_recipient_required" };
      if (outcome.physicalAttested !== true) return { ok: false, code: "physical_departure_confirmation_required" };
      if (!nonblank(outcome.reason)) return { ok: false, code: "disposition_reason_required" };
      hasNonStoreOutcome = true;
    }
    if (outcome.type === "write_off") {
      if (!options.isAdministrator || outcome.administratorConfirmed !== true || outcome.physicalAttested !== true) {
        return { ok: false, code: "administrator_confirmation_required" };
      }
      if (!nonblank(outcome.reason)) return { ok: false, code: "disposition_reason_required" };
      hasNonStoreOutcome = true;
    }
    if (outcome.type !== "store" && outcome.type !== "return_to_party" && outcome.type !== "write_off") {
      return { ok: false, code: "invalid_outcome_manifest" };
    }
    const current = consumed.get(source.id) ?? { cartons: 0, quantity: 0 };
    consumed.set(source.id, { cartons: current.cartons + outcome.cartons, quantity: current.quantity + outcome.quantity });
    totalCartons += outcome.cartons;
    totalQuantity += outcome.quantity;
  }

  if (input.holds.some((hold) => {
    const actual = consumed.get(hold.id);
    return !actual || actual.cartons !== hold.cartons || actual.quantity !== hold.quantity;
  })) return { ok: false, code: "source_hold_quantity_mismatch" };

  return {
    ok: true,
    terminalStatus: hasNonStoreOutcome ? "failed" : "passed",
    totalCartons,
    totalQuantity,
  };
}

export function fingerprintInboundPalletDisposition(input: InboundPalletDispositionInput): string {
  const outcomes = [...input.outcomes].sort((a, b) => a.outcomeLineKey.localeCompare(b.outcomeLineKey));
  const canonical = JSON.stringify({
    caseId: input.caseId,
    expectedCaseVersion: input.expectedCaseVersion,
    mode: input.mode,
    holdReason: input.holdReason?.trim() ?? null,
    outcomes: outcomes.map((row) => ({
      outcomeLineKey: row.outcomeLineKey,
      sourceHoldId: row.sourceHoldId,
      type: row.type,
      cartons: row.cartons,
      quantity: row.quantity,
      spqSnapshot: row.spqSnapshot,
      destinationLocationId: row.destinationLocationId ?? null,
      recipientPartyId: row.recipientPartyId ?? null,
      reason: row.reason?.trim() ?? null,
      physicalAttested: row.physicalAttested === true,
      administratorConfirmed: row.administratorConfirmed === true,
    })),
  });
  return createHash("sha256").update(canonical).digest("hex");
}
