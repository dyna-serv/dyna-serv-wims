// @vitest-environment jsdom

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PartyDetailActions } from "../party-detail-actions";

vi.mock("../../_actions", () => ({
  addPartyRoleAction: vi.fn(),
  removePartyRoleAction: vi.fn(),
  contactPartyAction: vi.fn(async (state: unknown) => state),
  deactivatePartyAction: vi.fn(),
}));

vi.mock("@/components/global/FormatSettingsProvider", () => ({
  useFormatSettings: () => ({ formatTime: () => "10:30 AM" }),
}));

describe("PartyDetailActions email composer", () => {
  it("renders the organization email in a familiar compose layout", () => {
    render(
      <PartyDetailActions
        partyId="org-1"
        partyName="Northwind Warehouse"
        partyEmail="ops@northwind.example"
        contactPerson="Morgan Lee"
        roles={[]}
        canManage
        hasEmail
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Contact Organization" }));

    const dialog = screen.getByRole("dialog", { name: "New Message" });
    expect(within(dialog).getByText("Morgan Lee")).toBeInTheDocument();
    expect(within(dialog).getByText("<ops@northwind.example>")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Subject")).toBeInTheDocument();
    expect(within(dialog).getByRole("textbox", { name: /^Message/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Send email" })).toBeInTheDocument();

    const composer = dialog.querySelector("[data-email-composer]");
    expect(dialog.parentElement).toHaveClass("max-w-2xl");
    expect(within(dialog).getByRole("button", { name: "Close composer" })).toHaveClass("h-11", "w-11");
  });
});
