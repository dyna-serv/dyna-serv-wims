// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PasswordField } from "../PasswordField";

describe("PasswordField", () => {
  it("reveals and masks the value with a named, stateful button", () => {
    render(<PasswordField id="password" label="Password" value="secret123" onChange={vi.fn()} autoComplete="current-password" />);
    const input = screen.getByLabelText(/Password/) as HTMLInputElement;
    expect(input.type).toBe("password");

    const showButton = screen.getByRole("button", { name: "Show password" });
    expect(showButton).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(showButton);

    expect(input.type).toBe("text");
    expect(screen.getByRole("button", { name: "Hide password" })).toHaveAttribute("aria-pressed", "true");
  });

  it("associates a field error with its input", () => {
    render(<PasswordField id="password" label="New password" value="" onChange={vi.fn()} autoComplete="new-password" error="Enter a new password." describedBy="password-help" />);
    const input = screen.getByLabelText(/New password/) as HTMLInputElement;
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", "password-help password-error");
    expect(screen.getByText("Enter a new password.")).toHaveAttribute("id", "password-error");
  });
});
