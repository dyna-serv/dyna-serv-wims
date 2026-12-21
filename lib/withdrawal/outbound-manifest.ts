export type OutboundManifestItemLot = {
  itemId: string;
  lotId: string;
  itemCode: string;
  lotNumber: string;
  cartons: number;
  quantity: number;
};

/** Physical verification is keyed by outbound Pallet ID + item + lot. */
export function aggregateOutboundManifestItemLots<T extends OutboundManifestItemLot>(rows: T[]): T[] {
  const grouped = new Map<string, T>();
  for (const row of rows) {
    const key = `${row.itemId}:${row.lotId}`;
    const existing = grouped.get(key);
    if (existing) {
      if (existing.itemCode !== row.itemCode || existing.lotNumber !== row.lotNumber) {
        throw new Error("Outbound manifest item/lot snapshots are inconsistent.");
      }
      existing.cartons += Number(row.cartons);
      existing.quantity += Number(row.quantity);
    } else {
      grouped.set(key, { ...row, cartons: Number(row.cartons), quantity: Number(row.quantity) });
    }
  }
  return [...grouped.values()];
}
