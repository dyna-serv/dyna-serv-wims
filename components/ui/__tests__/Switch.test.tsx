// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Switch } from "../Switch";

describe("Switch", () => {
  it("exposes the label and description and responds to keyboard input", async () => {
    const change = vi.fn();
    const user = userEvent.setup();
    render(<Switch label="Reduced motion" description="Reduce interface animations." align="end" onChange={change} />);
    const control = screen.getByRole("switch", { name: "Reduced motion" });
    expect(control).toHaveAccessibleDescription("Reduce interface animations.");
    await user.tab();
    expect(control).toHaveFocus();
    await user.keyboard(" ");
    expect(control).toBeChecked();
    expect(change).toHaveBeenCalledOnce();
  });

  it("does not toggle when disabled", async () => {
    const change = vi.fn();
    const user = userEvent.setup();
    render(<Switch label="Network access" disabled onChange={change} />);
    await user.click(screen.getByText("Network access"));
    expect(screen.getByRole("switch", { name: "Network access" })).toBeDisabled();
    expect(change).not.toHaveBeenCalled();
  });

  it("respects an explicit accessible name", () => {
    render(<Switch label="Visible label" aria-label="Custom name" description="Helpful detail" />);
    expect(screen.getByRole("switch", { name: "Custom name" })).toHaveAccessibleDescription("Helpful detail");
  });
});
