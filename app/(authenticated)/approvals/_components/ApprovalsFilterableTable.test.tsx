// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { ApprovalsFilterableTable } from "./ApprovalsFilterableTable";

describe("ApprovalsFilterableTable controls", () => {
  it("keeps search, filters, and request actions inside the Approval Requests card", () => {
    render(
      <ApprovalsFilterableTable
        rows={[]}
        currentUserId="user-1"
        metrics={{ pending: 0, approved: 0, expired: 0, archived: 0 }}
        archiveAction={() => undefined}
        archiveAllAction={() => undefined}
        approveAction={() => undefined}
        rejectAction={() => undefined}
        createOverrideAction={() => undefined}
      />,
    );

    const heading = screen.getByRole("heading", { name: "Approval Requests" });
    const card = heading.closest(".rounded-2xl");
    expect(card).not.toBeNull();
    const cardControls = within(card as HTMLElement);

    expect(cardControls.getByRole("combobox", { name: "Search approvals" })).toBeInTheDocument();
    expect(cardControls.getByRole("combobox", { name: "Reason" })).toBeInTheDocument();
    expect(cardControls.getByRole("button", { name: "Request Override" })).toBeInTheDocument();
    expect(cardControls.getByRole("button", { name: "Pending Review" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Pending Review" })).toHaveLength(1);
  });
});
