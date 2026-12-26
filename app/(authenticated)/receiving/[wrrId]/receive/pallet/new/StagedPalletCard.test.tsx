// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StagedPalletCard } from "./StagedPalletCard";

describe("StagedPalletCard", () => {
  it("keeps details collapsed beside Cancel pallet, then shows the On this pallet breakdown", () => {
    render(<StagedPalletCard
      draftId="draft-1"
      palletId="DSGC-PLT-000028"
      lineCount={1}
      cartonCount={10}
      statusMessage="Finish pallet grouping before assigning a location"
      details={[{ itemCode: "ITEM-A", itemName: "Material A", lotNumber: "LOT-1", cartonCount: 10, quantity: 20, ipNumber: "IP-22", spq: 2, uom: "piece", unitCbm: 0.131 } ]}
      detailsAction={vi.fn(async () => {})}
    />);

    const viewButton = screen.getByRole("button", { name: "View pallet details" });
    expect(viewButton.parentElement).toContainElement(screen.getByRole("button", { name: "Cancel pallet" }));
    expect(screen.queryByRole("region", { name: /On this pallet/ })).not.toBeInTheDocument();

    fireEvent.click(viewButton);
    expect(screen.getByRole("region", { name: "On this pallet: DSGC-PLT-000028" })).toBeInTheDocument();
    expect(screen.getByText("ITEM-A · Material A")).toBeInTheDocument();
    expect(screen.getByText("IP-22")).toBeInTheDocument();
    expect(screen.getByText("1.31")).toBeInTheDocument();
  });
});
