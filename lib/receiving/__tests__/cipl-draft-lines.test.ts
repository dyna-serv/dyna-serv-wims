import { describe, expect, it } from "vitest";
import { mapCiplParseToDraftLines } from "../cipl-draft-lines";
import type { CiplParseResult } from "@/lib/parsers/cipl-parser";
import type { WrrItemOption } from "@/lib/db/queries/items";

const item: WrrItemOption = {
  id: "item-1", defaultSupplierPartyId: "org-1", code: "MM89000201", name: "Plastic Reel",
  description: "PLASTIC REEL 22\"F_2", supplierItemCode: "MM89000201", customerItemCode: null,
  dsgcItemNumber: null, uom: "piece", volumeCbm: "0.0001", spq: 250, isPerishable: false,
};
function parsed(rows: CiplParseResult["rows"]): CiplParseResult {
  return { ok: true, fileName: "source.csv", header: { ciplReference: "INV-7" }, rows, errors: [], warnings: [] };
}

describe("mapCiplParseToDraftLines", () => {
  it("keeps source values directly on an unmapped WRR line", () => {
    const [line] = mapCiplParseToDraftLines(parsed([{
      itemCode: "UNKNOWN-44", customerItemCode: "N/A", description: "PLASTIC REEL 22\"F_2",
      expectedQty: 250, uom: "PC", mfgDate: "2026-10-01", expiryDate: "2028-10-01", remarks: "Keep dry",
    }]), []);
    expect(line).toMatchObject({
      itemId: "", itemWasMatched: false, isImportedSource: true,
      sourceItemCode: "UNKNOWN-44", customerItemCode: "N/A", description: "PLASTIC REEL 22\"F_2",
      expectedQty: "250", mfgDate: "2026-10-01", expiryDate: "2028-10-01", remarks: "Keep dry",
    });
  });

  it("auto-selects only a unique exact code match and derives total units from SPQ", () => {
    const [line] = mapCiplParseToDraftLines(parsed([{
      itemCode: "MM89000201", description: "PLASTIC REEL 22\"F_2", expectedQty: 1, uom: "BOX",
    }]), [item]);
    expect(line).toMatchObject({ itemId: "item-1", itemWasMatched: true, sourceQuantity: "1", quantityUnit: "boxes", expectedQty: "250", packageCount: "1" });
  });

  it("resolves an explicit customer code only against items.customer_item_code", () => {
    const customerItem = { ...item, id: "item-customer", code: "WIMS-100", customerItemCode: "UBOT-PN-1" };
    const conflictingWimsItem = { ...item, id: "item-wims", code: "UBOT-PN-1", customerItemCode: "OTHER-PN" };
    const [line] = mapCiplParseToDraftLines(parsed([{
      itemCode: "WIMS-100", customerItemCode: "UBOT-PN-1", expectedQty: 250, uom: "PC",
    }]), [customerItem, conflictingWimsItem]);
    expect(line.itemId).toBe("item-customer");
    expect(line.itemWasMatched).toBe(true);
  });

  it("leaves an ambiguous customer code unresolved", () => {
    const first = { ...item, id: "item-a", customerItemCode: "UBOT-PN-1" };
    const second = { ...item, id: "item-b", code: "OTHER-WIMS", customerItemCode: "UBOT-PN-1" };
    const [line] = mapCiplParseToDraftLines(parsed([{
      customerItemCode: "UBOT-PN-1", expectedQty: 250, uom: "PC",
    }]), [first, second]);
    expect(line.itemId).toBe("");
    expect(line.itemWasMatched).toBe(false);
  });
});
