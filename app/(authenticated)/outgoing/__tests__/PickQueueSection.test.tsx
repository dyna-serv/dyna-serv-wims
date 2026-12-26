// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PickListPickingProgress, PickListRow } from "@/lib/db/queries/withdrawals";
import { PickQueueSection } from "../_components/PickQueueSection";

const forPickingRow: PickListRow = {
  id: "pick-allocated",
  pickListNumber: "PL-ALLOCATED-001",
  status: "for_picking",
  customerPartyId: "organization-1",
  customerPartyName: "Summit Industrial Supply",
  endCustomerPartyId: "organization-1",
  endCustomerPartyName: "Summit Industrial Supply",
  flowType: "supplies",
  createdAt: new Date("2026-08-23T08:00:00Z"),
};

const readyRow: PickListRow = {
  ...forPickingRow,
  id: "pick-ready",
  pickListNumber: "PL-PICKED-001",
  status: "for_dispatch",
  dispatchReservationActive: true,
};

const counts = { all: 2, primary: 1, secondary: 1 };
const noProgress: Record<string, PickListPickingProgress> = {};

describe("PickQueueSection", () => {
  it("shows compact picking filters, saved progress, and the correct resume action", () => {
    render(<PickQueueSection
      mode="pick"
      rows={[forPickingRow, { ...forPickingRow, id: "pick-progress", pickListNumber: "PL-PROGRESS-001" }]}
      canExecute
      counts={counts}
      searchValue=""
      progress={{ "pick-progress": { requestedCartons: 10, pickedCartons: 4, hasActivity: true } }}
    />);

    expect(screen.getByRole("heading", { name: "Picking Queue" })).toBeInTheDocument();
    expect(screen.queryByText("Next step")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "For Picking 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "In Progress 1" })).toBeInTheDocument();
    expect(screen.getByText("4 / 10 cartons picked")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /resume picking/i })).toHaveAttribute(
      "href",
      "/pick-lists/pick-progress/pick/pallets",
    );
    expect(screen.getByRole("link", { name: /start picking/i })).toHaveAttribute(
      "href",
      "/pick-lists/pick-allocated/pick/pallets",
    );

    fireEvent.click(screen.getByRole("button", { name: "In Progress 1" }));
    expect(screen.queryByText("PL-ALLOCATED-001")).not.toBeInTheDocument();
    expect(screen.getByText("PL-PROGRESS-001")).toBeInTheDocument();
  });

  it("shows pending dispatch work as read-only and approved work with Dispatch", () => {
    render(<PickQueueSection
      mode="dispatch"
      rows={[{ ...readyRow, status: "pending_dispatch_approval" }, readyRow]}
      canExecute
      counts={counts}
      searchValue=""
      progress={{ "pick-ready": { requestedCartons: 8, pickedCartons: 8, hasActivity: true } }}
    />);

    expect(screen.getByRole("heading", { name: "Dispatch Queue" })).toBeInTheDocument();
    expect(screen.getByText("Awaiting Supervisor")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^dispatch/i })).toHaveAttribute(
      "href",
      "/pick-lists/pick-ready/dispatch",
    );
    expect(screen.getByRole("button", { name: "Pending Approval 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ready for Dispatch 1" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pending Approval 1" }));
    expect(screen.queryByRole("link", { name: /^dispatch/i })).not.toBeInTheDocument();
  });

  it("keeps expired approved reservations visible but out of Ready for Dispatch", () => {
    const expiredRow = { ...readyRow, dispatchReservationActive: false };
    render(<PickQueueSection
      mode="dispatch"
      rows={[expiredRow]}
      canExecute
      counts={{ all: 1, primary: 0, secondary: 0 }}
      searchValue=""
      progress={noProgress}
    />);

    expect(screen.getByText("Reservation expired")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^review/i })).toHaveAttribute(
      "href",
      "/pick-lists/pick-ready/dispatch",
    );
    fireEvent.click(screen.getByRole("button", { name: "Ready for Dispatch 0" }));
    expect(screen.queryByText("PL-PICKED-001")).not.toBeInTheDocument();
  });

  it("renders a search field for Pick List number or customer and a compact empty state", () => {
    render(<PickQueueSection mode="dispatch" rows={[]} canExecute counts={{ all: 0, primary: 0, secondary: 0 }} progress={noProgress} searchValue="" />);

    expect(screen.getByRole("searchbox", { name: "Search Pick Lists by number or customer" })).toBeInTheDocument();
    expect(screen.getByText("No Pick Lists are awaiting dispatch.")).toBeInTheDocument();
  });
});
