import { describe, expect, it } from "vitest";
import { summarizePalletPickQuantities } from "../pallet-inventory";

describe("pallet carton movement summary", () => {
  it("keeps outstanding reservations separate from partial picks and shipped cartons per item/lot", () => {
    const quantities = summarizePalletPickQuantities([
      { palletContentId: "lot-a", status: "reserved", cartonsReserved: 8, cartonsPicked: 3, cartonsReleased: 1 },
      { palletContentId: "lot-a", status: "dispatched", cartonsReserved: 2, cartonsPicked: 2, cartonsReleased: 0 },
      { palletContentId: "lot-b", status: "picked", cartonsReserved: 5, cartonsPicked: 5, cartonsReleased: 0 },
      { palletContentId: "lot-b", status: "voided", cartonsReserved: 3, cartonsPicked: 0, cartonsReleased: 0 },
    ]);
    expect(quantities.get("lot-a")).toEqual({ reserved: 4, picked: 3, shipped: 2 });
    expect(quantities.get("lot-b")).toEqual({ reserved: 0, picked: 5, shipped: 0 });
  });
});
