// @vitest-environment jsdom

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApprovalsFilterableTable } from "./ApprovalsFilterableTable";

describe("ApprovalsFilterableTable controls", () => {
  it("keeps search and one grouped Filters control in the Approval Requests card", () => {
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
    const card = heading.closest(".rounded-xl");
    expect(card).not.toBeNull();
    const cardControls = within(card as HTMLElement);
    expect(cardControls.getByRole("combobox", { name: "Search approvals" })).toBeInTheDocument();
    expect(cardControls.getByRole("button", { name: "Filters" })).toHaveAttribute("aria-expanded", "false");
    expect(cardControls.getByRole("button", { name: "Request Override" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Reason" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pending review" })).not.toBeInTheDocument();

    fireEvent.click(cardControls.getByRole("button", { name: "Filters" }));
    const filters = screen.getByRole("dialog", { name: "Filters" });
    expect(within(filters).getByRole("combobox", { name: "Reason" })).toBeInTheDocument();
    expect(within(filters).getByRole("group", { name: "Status" })).toBeInTheDocument();
    fireEvent.click(within(filters).getByRole("button", { name: "Pending review" }));
    expect(cardControls.getByRole("button", { name: "Filters, 1 active" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByText(/No approval requests match the current search and filters/)).toHaveLength(2);
    fireEvent.click(within(filters).getByRole("button", { name: "Clear all" }));
    expect(cardControls.getByRole("button", { name: "Filters" })).toHaveAttribute("aria-expanded", "true");
    expect(within(filters).getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByText("There are no approval requests to show.")).toHaveLength(2);
  });
});