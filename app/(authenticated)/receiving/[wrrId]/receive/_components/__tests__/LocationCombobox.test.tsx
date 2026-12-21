// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LocationCombobox } from "../LocationCombobox";

const options = [
  { id: "blocked", label: "A-01", disabled: true },
  { id: "first", label: "A-02", capacity: { occupied: 2, maximum: 10 } },
  { id: "second", label: "A-03" },
];

describe("LocationCombobox", () => {
  it("navigates enabled options and selects with Enter", () => {
    const onChange = vi.fn();
    render(<LocationCombobox id="location" ariaLabel="Destination" options={options} onChange={onChange} />);
    const input = screen.getByRole("combobox", { name: "Destination" });
    fireEvent.focus(input);
    expect(input).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveAttribute("aria-activedescendant", "location-option-1");
    expect(screen.getByRole("option", { name: /A-02/ })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("first");
    expect(input).toHaveValue("A-02");
    expect(input).toHaveAttribute("aria-expanded", "false");
  });

  it("accepts an exact scanned label and reports an unknown scan", () => {
    const onChange = vi.fn();
    render(<LocationCombobox id="location" ariaLabel="Destination" options={options} onChange={onChange} />);
    const input = screen.getByRole("combobox", { name: "Destination" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "a-03" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("second");
    fireEvent.change(input, { target: { value: "unknown" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getAllByRole("status").map((node) => node.textContent).join(" ")).toMatch(/Location not found/);
    expect(onChange).not.toHaveBeenCalledWith("blocked");
  });

  it("closes on Escape and ignores disabled options", () => {
    const onChange = vi.fn();
    render(<LocationCombobox id="location" ariaLabel="Destination" options={options} onChange={onChange} />);
    const input = screen.getByRole("combobox", { name: "Destination" });
    fireEvent.focus(input);
    fireEvent.click(screen.getByRole("option", { name: "A-01" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
