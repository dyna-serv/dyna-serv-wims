// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getPageGuide } from "@/lib/help/catalog";
import { PageGuideControl } from "../PageGuideControl";

const guide = getPageGuide("inventory");

describe("PageGuideControl", () => {
  it("opens only on activation, presents the shared guide content, and restores focus", async () => {
    if (!guide) throw new Error("Inventory guide fixture is missing");
    const user = userEvent.setup();
    render(<PageGuideControl guide={guide} />);

    const trigger = screen.getByRole("button", { name: "Page guide" });
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: guide.title });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText(guide.purpose)).toBeInTheDocument();
    expect(within(dialog).getAllByRole("list")).toHaveLength(2);
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    await user.click(within(dialog).getByRole("button", { name: "Close page guide" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("supports Escape and uses the approved floor touch target", async () => {
    if (!guide) throw new Error("Inventory guide fixture is missing");
    const user = userEvent.setup();
    render(<PageGuideControl guide={guide} floor />);
    const trigger = screen.getByRole("button", { name: "Page guide" });
    expect(trigger).toHaveClass("h-14", "w-14");

    await user.click(trigger);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });
});
