// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const useContextMock = vi.hoisted(() => vi.fn());
vi.mock("@/components/global/AuthenticatedShellBoundary", () => ({
  useShellAuthorizationContext: () => useContextMock(),
}));

import { HelpGuideLibrary } from "../HelpGuideLibrary";
import { getPageGuide } from "@/lib/help/catalog";

describe("HelpGuideLibrary", () => {
  it("shows the same page guide content and searches definitions and process steps", async () => {
    useContextMock.mockReturnValue({
      activeRoleKeys: ["warehouse_staff"],
      grants: [{ resource: "pick_list", action: "read", scopeKind: "global" }],
      partyScopes: [],
    });
    const user = userEvent.setup();
    render(<HelpGuideLibrary />);

    const guide = getPageGuide("pick-list");
    if (!guide) throw new Error("Pick list guide fixture missing");
    await user.click(screen.getByRole("button", { name: new RegExp(guide.title) }));
    expect(screen.getByRole("article", { name: guide.title })).toHaveTextContent(guide.purpose);

    await user.clear(screen.getByRole("searchbox", { name: "Find a guide" }));
    await user.type(screen.getByRole("searchbox", { name: "Find a guide" }), "completed withdrawal");
    expect(screen.getAllByText(guide.title).length).toBeGreaterThan(0);
  });

  it("shows no permission based guide entries while authorization context is unavailable", () => {
    useContextMock.mockReturnValue(null);
    render(<HelpGuideLibrary />);
    expect(screen.getByText("0 guides available for your access.")).toBeInTheDocument();
  });
});
