// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PartyForm } from "../party-form";

describe("Organization form", () => {
  it("keeps entered details after a failed save", async () => {
    const user = userEvent.setup();
    const action = vi.fn(async () => ({ fieldErrors: { code: "This code is already in use." } }));
    render(<PartyForm action={action} cancelHref="/enrollment" />);
    await user.type(screen.getByRole("textbox", { name: /Organization Code/ }), "ORG-1");
    await user.type(screen.getByRole("textbox", { name: /Organization Name/ }), "Example");
    await user.click(screen.getByRole("button", { name: "Create Organization" }));
    await waitFor(() => expect(screen.getByRole("link", { name: "This code is already in use." })).toBeTruthy());
    expect((screen.getByRole("textbox", { name: /Organization Name/ }) as HTMLInputElement).value).toBe("Example");
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
  });

  it("clears dependent relationships when a business role is removed", async () => {
    const user = userEvent.setup();
    const action = vi.fn(async () => ({}));
    render(<PartyForm action={action} cancelHref="/enrollment" />);
    await user.click(screen.getByRole("checkbox", { name: /Customer Direct commercial buyer/ }));
    const relationship = screen.getByRole("checkbox", { name: /VMI Customer/ }) as HTMLInputElement;
    await user.click(relationship);
    await user.click(screen.getByRole("checkbox", { name: /Customer Direct commercial buyer/ }));
    await user.click(screen.getByRole("checkbox", { name: /Customer Direct commercial buyer/ }));
    expect(relationship.checked).toBe(false);
  });
});
