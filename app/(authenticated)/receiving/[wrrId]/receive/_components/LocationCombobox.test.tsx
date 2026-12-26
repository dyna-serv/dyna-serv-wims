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
          { id: "A02-1", label: "A02-1", detail: "Storage" },
          { id: "A03-1", label: "A03-1", detail: "Storage" },
        ]}
        onChange={vi.fn()}
      />,
    );

    const input = screen.getByRole("combobox");
    fireEvent.focus(input);

    const listbox = screen.getByRole("listbox");
    expect(listbox).toHaveClass("relative", "overflow-y-auto", "overscroll-contain");
    expect(listbox).not.toHaveClass("bottom-full");

    fireEvent.click(screen.getByRole("option", { name: /A02-1/ }));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("filters partial text without an error and emits the canonical location ID", () => {
    const onChange = vi.fn();
    render(<LocationCombobox id="canonical" options={[
      { id: "11111111-1111-4111-8111-111111111111", label: "B01-1" },
      { id: "22222222-2222-4222-8222-222222222222", label: "B02-1" },
    ]} onChange={onChange} required />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "B1" } });
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "B01-1" }));
    expect(onChange).toHaveBeenLastCalledWith("11111111-1111-4111-8111-111111111111");
    expect(input).toHaveValue("B01-1");
  });

  it("shows verified recommendations first and keeps searched unavailable positions visible afterward", () => {
    render(<LocationCombobox id="ordered" options={[
      { id: "A01-1", label: "A01-1", detail: "Location full", disabled: true, recommendationRank: 3 },
      { id: "A03-1", label: "A03-1", detail: "Storage · 165 CBM available", recommendationRank: 2 },
      { id: "A02-1", label: "A02-1", detail: "165 CBM available", recommendationRank: 1 },
    ]} />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    expect(screen.getAllByRole("option").map((option) => option.textContent?.trim().slice(0, 5)))
      .toEqual(["A02-1", "A03-1", "A01-1"]);
    fireEvent.change(input, { target: { value: "A01-1" } });
    expect(screen.getByRole("option", { name: /A01-1/i })).toHaveAttribute("aria-disabled", "true");
  });

  it("filters case-insensitive single-letter partial queries and leaves assignment blank until selection", () => {
    const onChange = vi.fn();
    render(<LocationCombobox id="letter-filter" name="location" options={[
      { id: "uuid-b1", label: "B01-1" }, { id: "uuid-b2", label: "B02-1" }, { id: "uuid-a1", label: "A07-1" },
    ]} onChange={onChange} required />);
    const input = screen.getByRole("combobox");
    expect(input).toHaveValue("");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "b" } });
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: "A" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.click(screen.getByRole("option", { name: "A07-1" }));
    expect(onChange).toHaveBeenLastCalledWith("uuid-a1");
  });

  it("keeps suggestions closed when focusing a selected location so the submit action stays reachable", () => {
    render(<LocationCombobox id="selected-location" defaultValue="A01-1" options={[
      { id: "A01-1", label: "A01-1" },
      { id: "A01-2", label: "A01-2" },
    ]} required />);
    const input = screen.getByRole("combobox");

    fireEvent.focus(input);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "A01-2" } });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "A01-2" })).toBeInTheDocument();
  });
});
