import { isCartonUom, type CiplParseResult } from "@/lib/parsers/cipl-parser";
import { isAutomaticIdentity, matchByCustomerItemCode, matchItemAgainstCatalog } from "@/lib/parsers/item-matcher";
import type { WrrItemOption } from "@/lib/db/queries/items";

export type CiplDraftLine = {
  itemId: string;
  sourceItemCode: string;
  customerItemCode: string;
  description: string;
  lotNumber: string;
  mfgDate: string;
  expiryDate: string;
  expectedQty: string;
  sourceQuantity: string;
  quantityUnit: "boxes" | "units";
  spq: string;
  packageCount: string;
  unitCbm: string;
  uom: string;
  remarks: string;
  disposition: "store" | "inspect";
  itemWasMatched: boolean;
  isImportedSource: true;
};

/** Populate the editable WRR draft directly from parsed CIPL rows. Item
 * identity is only attached for a unique, high-confidence code match. All
 * source evidence stays on the WRR line when identity is unresolved. */
export function mapCiplParseToDraftLines(result: CiplParseResult, catalog: WrrItemOption[]): CiplDraftLine[] {
  return result.rows.map((row) => {
    const customerMatch = matchByCustomerItemCode(row.customerItemCode, catalog);
    // CIPL itemCode is the primary WIMS identity (Cust P/N). An unmatched
    // customerItemCode (UBOT P/N) must not prevent that primary code from
    // resolving against the enrolled catalog. A true customer-code match
    // still takes precedence because it is the explicit cross-reference.
    const match = customerMatch.status === "matched" ? null : matchItemAgainstCatalog({
      itemCode: row.itemCode,
      description: row.description,
    }, catalog);
    const item = customerMatch.status === "matched" ? customerMatch.item : match?.bestMatch?.item;
    const matched = customerMatch.status === "matched" || Boolean(item && match && isAutomaticIdentity(match));
    const quantityUnit = isCartonUom(row.uom) || (row.expectedQty === undefined && row.packageCount !== undefined) ? "boxes" : "units";
    const documentQuantity = row.expectedQty ?? row.packageCount;
    const spq = matched && item ? item.spq : row.spq;
    const quantity = documentQuantity !== undefined ? String(documentQuantity) : "";
    const validSpq = Number.isInteger(Number(spq)) && Number(spq) > 0;
    const expectedQty = quantityUnit === "boxes"
      ? validSpq && quantity ? String(Number(quantity) * Number(spq)) : ""
      : row.expectedQty !== undefined ? String(row.expectedQty) : quantity;
    const packageCount = quantityUnit === "boxes"
      ? quantity
      : validSpq && row.expectedQty !== undefined && Number(row.expectedQty) % Number(spq) === 0
        ? String(Number(row.expectedQty) / Number(spq))
        : "";

    return {
      itemId: matched && item ? item.id : "",
      sourceItemCode: row.itemCode ?? "",
      customerItemCode: row.customerItemCode ?? "",
      description: row.description ?? (matched ? item?.description?.trim() || item?.name || "" : ""),
      lotNumber: row.lotNumber ?? "",
      mfgDate: row.mfgDate ?? "",
      expiryDate: row.expiryDate ?? "",
      expectedQty,
      sourceQuantity: quantity,
      quantityUnit,
      spq: spq === undefined ? "" : String(spq),
      packageCount,
      unitCbm: row.cbm !== undefined ? String(row.cbm) : matched && item ? item.volumeCbm : "",
      uom: (row.uom ?? (matched ? item?.uom : "") ?? "").toLowerCase(),
      remarks: row.remarks ?? "",
      disposition: row.disposition ?? "store",
      itemWasMatched: matched,
      isImportedSource: true,
    };
  });
}
