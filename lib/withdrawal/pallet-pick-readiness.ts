export type PickReadinessAllocation = {
  pickListItemId: string;
  itemCode: string;
  itemName: string;
  palletId: string;
  status: string;
  reservedCartons: number;
  pickedCartons: number;
  releasedCartons: number;
  reservedUnits: number;
  pickedUnits: number;
};

export type PickReadinessLine = { id: string; itemCode: string; qty: number };

export function evaluatePalletPickReadiness(allocations: PickReadinessAllocation[], lines: PickReadinessLine[]) {
  const pickedByLine = new Map<string, number>();
  for (const allocation of allocations) pickedByLine.set(allocation.pickListItemId, (pickedByLine.get(allocation.pickListItemId) ?? 0) + Number(allocation.pickedUnits));
  const incomplete = allocations.filter((allocation) => allocation.status !== "picked"
    || Number(allocation.pickedCartons) !== Number(allocation.reservedCartons)
    || Number(allocation.pickedUnits) !== Number(allocation.reservedUnits));
  const mismatchedLines = lines.filter((line) => Number(pickedByLine.get(line.id) ?? 0) !== Number(line.qty));
  return {
    ready: allocations.length > 0 && incomplete.length === 0 && mismatchedLines.length === 0,
    incomplete: incomplete.map((allocation) => ({
      palletId: allocation.palletId,
      itemCode: allocation.itemCode,
      itemName: allocation.itemName,
      remainingCartons: Math.max(0, Number(allocation.reservedCartons) - Number(allocation.pickedCartons) - Number(allocation.releasedCartons)),
      status: allocation.status,
    })),
    mismatchedLines,
  };
}
