// @vitest-environment jsdom
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FilterDateInput, FilterSearchInput, FilterSelect } from "../index";

describe("filter controls", () => {
  it("renders a labeled searchable select and reports changes", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <FilterSelect
        label="Organization"
        value="all"
        options={[
          { value: "all", label: "All Organizations" },
          { value: "org-1", label: "Northwind Supplies" },
        ]}
        onChange={onChange}
      />,
    );

    const select = screen.getByRole("combobox", { name: "Organization" });
    expect(select.closest("[data-ui='filter-select']")).toHaveClass("h-12", "rounded-xl");
    await user.click(screen.getByRole("button", { name: /show options/i }));
    await user.click(await screen.findByRole("option", { name: "Northwind Supplies" }));
    expect(onChange).toHaveBeenCalledWith("org-1");
  });

  it("renders the shared accessible date field and preserves its form name", () => {
    render(<FilterDateInput label="From" name="from" />);
    expect(screen.getByRole("spinbutton", { name: /month.*from/i })).toBeInTheDocument();
    expect(document.querySelector('input[type="date"][name="from"]')).toBeInTheDocument();
    expect(document.querySelector("[data-ui='filter-date-input']")).toBeInTheDocument();
  });

  it("renders the canonical 48px search control", () => {
    render(<FilterSearchInput aria-label="Search documents" value="abc" onChange={() => {}} onClear={() => {}} />);
    const input = screen.getByRole("combobox", { name: "Search documents" });
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveClass("h-12", "rounded-xl");
    expect(screen.getByRole("button", { name: "Clear search" })).toBeInTheDocument();
  });
});
