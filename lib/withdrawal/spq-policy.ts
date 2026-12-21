export type InventoryModel = "supplies" | "vmi" | "trading";
export type WithdrawalPackPolicy = "required" | "advisory" | "loose_allowed";

export function defaultWithdrawalPackPolicy(model: InventoryModel): WithdrawalPackPolicy {
  return model === "supplies" ? "loose_allowed" : "required";
}

export function packConversion(packs: number, spq: number): { packs: number; spq: number; baseUnits: number } | null {
  if (!Number.isSafeInteger(packs) || packs < 0 || !Number.isSafeInteger(spq) || spq < 1) return null;
  const baseUnits = packs * spq;
  if (!Number.isSafeInteger(baseUnits)) return null;
  return { packs, spq, baseUnits };
}

export type PackValidation =
  | { valid: true; packCount: number | null; baseUnits: number; policy: WithdrawalPackPolicy; spqSnapshot: number }
  | { valid: false; code: "invalid_quantity" | "invalid_spq" | "pack_multiple_required"; nearestValidBaseUnits: number[] };

export function validateWithdrawalQuantity(input: {
  baseUnits: number;
  spq: number | null | undefined;
  policy: WithdrawalPackPolicy;
  looseUnitOverrideAuthorized?: boolean;
}): PackValidation {
  const { baseUnits, spq, policy, looseUnitOverrideAuthorized = false } = input;
  if (!Number.isSafeInteger(baseUnits) || baseUnits <= 0) return { valid: false, code: "invalid_quantity", nearestValidBaseUnits: [] };
  if (!Number.isSafeInteger(spq) || (spq ?? 0) < 1) return { valid: false, code: "invalid_spq", nearestValidBaseUnits: [] };
  const spqValue = spq as number;
  const validMultiple = baseUnits % spqValue === 0;
  if (policy === "required" && !validMultiple && !looseUnitOverrideAuthorized) {
    const lower = Math.floor(baseUnits / spqValue) * spqValue;
    const upper = Math.ceil(baseUnits / spqValue) * spqValue;
    return { valid: false, code: "pack_multiple_required", nearestValidBaseUnits: [lower, upper].filter((value) => value > 0) };
  }
  return { valid: true, packCount: validMultiple ? baseUnits / spqValue : null, baseUnits, policy, spqSnapshot: spqValue };
}
