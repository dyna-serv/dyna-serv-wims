import { piecesToBoxes } from "@/lib/inventory/quantities";
import { evaluateExpiry } from "@/lib/inventory/expiry-policy";
import type { StockViewRow } from "@/lib/db/queries/inventory";
import type { StockPalletTrace } from "@/lib/db/queries/pallet-monitoring";
import type { AggregatedLot, GroupedItem } from "../_components/StockViewFilterableRegister";

/** Groups authoritative balance rows without turning pallet trace into a second balance source. */
export function groupStockByItem(rows: StockViewRow[], palletTrace: Record<string, StockPalletTrace[]>): GroupedItem[] {
  const itemMap = new Map<string, {
    itemId: string; itemCode: string; itemName: string; organizationName: string | null; categoryName: string | null; subcategoryName: string | null; inventoryModel: string; uom: string; isPerishable: boolean; flowType: "vmi" | "trading" | "supplies"; organizationId: string | null;
    codes: string; customerName: string | null; totalIn: number; totalOut: number; spq: number; pcsOnHand: number; boxesOnHand: number; cbmOccupied: number;
    lotMap: Map<string, { lot: AggregatedLot }>;
    insertionOrder: string[];
  }>();

  for (const row of rows) {
    const expiryState = evaluateExpiry({ ...row, expiryPolicy: row.expiryPolicy ?? "block_release" });
    const availableQty = expiryState.eligible ? Math.max(0, row.qtyRemaining - row.qtyCommitted) : 0;
    const uncommitted = Math.max(0, row.qtyRemaining - row.qtyCommitted);
    let itemEntry = itemMap.get(row.itemId);
    if (!itemEntry) {
      itemEntry = {
        itemId: row.itemId, itemCode: row.itemCode, itemName: row.itemName,
        organizationName: row.organizationName ?? row.customerName ?? null,
        categoryName: row.categoryName ?? null, subcategoryName: row.subcategoryName ?? null,
        inventoryModel: row.inventoryModel ?? (row.flowType ? row.flowType.toUpperCase() : "TRADING"),
        uom: row.uom, isPerishable: row.isPerishable, flowType: row.flowType ?? "trading",
        organizationId: row.organizationId ?? null,
        codes: [row.supplierItemCode, row.customerItemCode, row.dsgcItemNumber].filter(Boolean).join(" · "),
        customerName: row.customerName ?? null, totalIn: 0, totalOut: 0, spq: row.spq ?? 1,
        pcsOnHand: 0, boxesOnHand: 0, cbmOccupied: 0, lotMap: new Map(), insertionOrder: [],
      };
      itemMap.set(row.itemId, itemEntry);
    }
    const spq = row.spq ?? itemEntry.spq ?? 1;
    itemEntry.spq = spq;
    const qtyReceived = row.qtyReceived ?? row.qtyRemaining;
    itemEntry.totalIn += qtyReceived;
    itemEntry.totalOut += Math.max(0, qtyReceived - row.qtyRemaining);
    itemEntry.pcsOnHand += row.qtyRemaining;
    itemEntry.boxesOnHand += piecesToBoxes(row.qtyRemaining, spq);
    itemEntry.cbmOccupied += piecesToBoxes(row.qtyRemaining, spq) * Number(row.volumeCbm ?? 0);

    let lotEntry = itemEntry.lotMap.get(row.lotId);
    if (!lotEntry) {
      itemEntry.insertionOrder.push(row.lotId);
      lotEntry = { lot: {
        lotId: row.lotId, lotNumber: row.lotNumber, lotStatus: row.lotStatus,
        manufactureDate: row.manufactureDate ?? null, expiryDate: row.expiryDate,
        receivedAt: row.receivedAt, locationLabels: [], availableQty: 0, onHandQty: 0,
        committedQty: 0, expiryBlockedQty: 0, expiryAcknowledgementRequiredQty: 0,
        qualityUnavailableQty: 0, priority: 0, pallets: palletTrace[row.lotId] ?? [],
      } };
      itemEntry.lotMap.set(row.lotId, lotEntry);
    }
    lotEntry.lot.locationLabels.push(row.locationLabel);
    lotEntry.lot.availableQty += availableQty;
    lotEntry.lot.onHandQty += row.qtyRemaining;
    lotEntry.lot.committedQty += row.qtyCommitted;
    if (expiryState.pastExpiry && row.expiryPolicy === "block_release" && row.lotStatus === "available") {
      lotEntry.lot.expiryBlockedQty += uncommitted;
    } else if (expiryState.requiresAcknowledgement) {
      lotEntry.lot.expiryAcknowledgementRequiredQty += uncommitted;
    }
    if (row.lotStatus !== "available" || expiryState.error) lotEntry.lot.qualityUnavailableQty += uncommitted;
  }

  return [...itemMap.values()].map((entry) => {
    const lots = entry.insertionOrder.map((lotId, index) => ({ ...entry.lotMap.get(lotId)!.lot, priority: index + 1 }));
    return {
      itemId: entry.itemId, itemCode: entry.itemCode, itemName: entry.itemName,
      organizationName: entry.organizationName, categoryName: entry.categoryName,
      subcategoryName: entry.subcategoryName, inventoryModel: entry.inventoryModel,
      uom: entry.uom, isPerishable: entry.isPerishable, flowType: entry.flowType,
      organizationId: entry.organizationId, availableQty: lots.reduce((sum, lot) => sum + lot.availableQty, 0),
      codes: entry.codes, customerName: entry.customerName,
      lotNumbers: lots.map((lot) => lot.lotNumber).join(", "),
      locationLabels: [...new Set(lots.flatMap((lot) => lot.locationLabels))].join(", "),
      totalIn: entry.totalIn, totalOut: entry.totalOut, spq: entry.spq,
      boxesOnHand: entry.boxesOnHand, totalQty: entry.pcsOnHand, pcsOnHand: entry.pcsOnHand,
      cbmOccupied: entry.cbmOccupied, lots,
    };
  });
}
