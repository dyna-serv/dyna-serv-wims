type DispositionEvidence = { type: string; quantity: number };

/** A damaged pick is clear only after its linked inspection case has terminally
 * dispositioned the exact damaged quantity for that source allocation. */
export function hasTerminalDamagedPickDisposition(input: {
  cartonsDamaged: number;
  quantityDamaged: number;
  inspectionCaseId: string | null;
  caseStatus: string | null;
  caseContext: string | null;
  caseAllocationId: string | null;
  caseHeldCartons: number | null;
  caseHeldQuantity: number | null;
  dispositions: DispositionEvidence[];
}, allocationId: string): boolean {
  if (input.cartonsDamaged === 0 && input.quantityDamaged === 0) return true;
  if (!input.inspectionCaseId || (input.caseStatus !== "passed" && input.caseStatus !== "failed")
      || input.caseContext !== "outbound" || input.caseAllocationId !== allocationId
      || input.caseHeldCartons !== input.cartonsDamaged || input.caseHeldQuantity !== input.quantityDamaged) return false;
  return input.dispositions.length > 0
    && input.dispositions.every((row) => Number.isSafeInteger(row.quantity) && row.quantity > 0
      && ["store", "write_off", "return_to_party"].includes(row.type))
    && input.dispositions.reduce((sum, row) => sum + row.quantity, 0) === input.quantityDamaged;
}
