// @vitest-environment jsdom
import React, { useState } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Modal } from "../Modal";

describe("Modal accessibility", () => {
  it("inherits the floor surface even when a touch activation leaves focus on the body", async () => {
    render(<main data-surface="floor"><Modal isOpen onClose={() => {}} title="Review floor work"><button>Continue</button></Modal></main>);
    const dialog = await screen.findByRole("dialog", { name: "Review floor work" });
    await waitFor(() => expect(dialog).toHaveAttribute("data-surface", "floor"));
    expect(screen.getByRole("button", { name: "Close modal" })).toHaveClass("min-h-14", "min-w-14");
  });

  it("names the dialog and restores focus to the opening control", async () => {
    function Example() {
      const [open, setOpen] = useState(false);
      return <><button onClick={() => setOpen(true)}>Open details</button><Modal isOpen={open} onClose={() => setOpen(false)} title="Pallet details" description="Review the pallet."><button>Review</button></Modal></>;
    }
    render(<Example />);
    const trigger = screen.getByRole("button", { name: "Open details" });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "Pallet details" });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("keeps keyboard focus inside an untitled dialog and respects disabled Escape", async () => {
    const user = userEvent.setup();
    const onClose = () => {};
    render(<Modal isOpen onClose={onClose} ariaLabel="Review changes" closeOnEsc={false}><button>First action</button><button>Last action</button></Modal>);
    const dialog = await screen.findByRole("dialog", { name: "Review changes" });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.tab();
    await user.tab();
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: "Review changes" })).toBeTruthy();
  });
});
