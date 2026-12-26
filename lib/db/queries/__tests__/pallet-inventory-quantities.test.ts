import { describe, expect, it } from "vitest";
import { summarizePalletPickQuantities } from "../pallet-inventory";

describe("pallet carton movement summary", () => {
  it("keeps outstanding reservations separate from partial picks and shipped cartons per item/lot", () => {
    const quantities = summarizePalletPickQuantities([
      { palletContentId: "lot-a", status: "reserved", cartonsReserved: 8, cartonsPicked: 3, cartonsReleased: 1 },
      { palletContentId: "lot-a", status: "dispatched", ledgerConfirmed: true, cartonsReserved: 2, cartonsPicked: 2, cartonsReleased: 0 },
      { palletContentId: "lot-a", status: "reserved", pickListStatus: "allocated", cartonsReserved: 2, cartonsPicked: 0, cartonsReleased: 0 },
      { palletContentId: "lot-b", status: "picked", cartonsReserved: 5, cartonsPicked: 5, cartonsReleased: 0 },
      { palletContentId: "lot-b", status: "voided", cartonsReserved: 3, cartonsPicked: 0, cartonsReleased: 0 },
    ]);
    expect(quantities.get("lot-a")).toEqual({ reserved: 4, pendingHold: 2, picked: 3, shipped: 2, needsReview: false });
    expect(quantities.get("lot-b")).toEqual({ reserved: 0, pendingHold: 0, picked: 5, shipped: 0, needsReview: false });
    expect(summarizePalletPickQuantities([{ palletContentId: "lot-c", status: "dispatched", ledgerConfirmed: false, cartonsReserved: 3, cartonsPicked: 3, cartonsReleased: 0 }]).get("lot-c"))
      .toEqual({ reserved: 0, pendingHold: 0, picked: 0, shipped: 0, needsReview: true });
  });
});
