// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LocationCombobox } from "./LocationCombobox";

describe("LocationCombobox", () => {
  it("opens in a viewport-bounded list and closes after a canonical location is chosen", () => {
    render(
      <LocationCombobox
        id="location"
        name="locationLabel"
        options={[
          { id: "A1-02", label: "A1-02", detail: "Storage" },
          { id: "A1-03", label: "A1-03", detail: "Storage" },
        ]}
        onChange={vi.fn()}
      />,
    );

    const input = screen.getByRole("combobox");
    fireEvent.focus(input);

    const listbox = screen.getByRole("listbox");
    expect(listbox).toHaveClass("relative", "overflow-y-auto", "overscroll-contain");
    expect(listbox).not.toHaveClass("bottom-full");

    fireEvent.click(screen.getByRole("option", { name: /A1-02/ }));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("filters partial text without an error and emits the canonical location ID", () => {
    const onChange = vi.fn();
    render(<LocationCombobox id="canonical" options={[
      { id: "11111111-1111-4111-8111-111111111111", label: "B1-01" },
      { id: "22222222-2222-4222-8222-222222222222", label: "B1-02" },
    ]} onChange={onChange} required />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "B1" } });
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "B1-01" }));
    expect(onChange).toHaveBeenLastCalledWith("11111111-1111-4111-8111-111111111111");
    expect(input).toHaveValue("B1-01");
  });

  it("shows verified recommendations first and keeps searched unavailable positions visible afterward", () => {
    render(<LocationCombobox id="ordered" options={[
      { id: "A1-01", label: "A1-01", detail: "Location full", disabled: true, recommendationRank: 3 },
      { id: "A1-03", label: "A1-03", detail: "Storage · 165 CBM available", recommendationRank: 2 },
      { id: "A1-02", label: "A1-02", detail: "165 CBM available", recommendationRank: 1 },
    ]} />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    expect(screen.getAllByRole("option").map((option) => option.textContent?.trim().slice(0, 5)))
      .toEqual(["A1-02", "A1-03", "A1-01"]);
    fireEvent.change(input, { target: { value: "A1-01" } });
    expect(screen.getByRole("option", { name: /A1-01/i })).toHaveAttribute("aria-disabled", "true");
  });

  it("filters case-insensitive single-letter partial queries and leaves assignment blank until selection", () => {
    const onChange = vi.fn();
    render(<LocationCombobox id="letter-filter" name="location" options={[
      { id: "uuid-b1", label: "B1-01" }, { id: "uuid-b2", label: "B1-02" }, { id: "uuid-a1", label: "A1-07" },
    ]} onChange={onChange} required />);
    const input = screen.getByRole("combobox");
    expect(input).toHaveValue("");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "b" } });
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: "A" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.click(screen.getByRole("option", { name: "A1-07" }));
    expect(onChange).toHaveBeenLastCalledWith("uuid-a1");
  });
});
