// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LocationCombobox } from "./LocationCombobox";

describe("LocationCombobox", () => {
  it("opens below the field and closes after a location is chosen", () => {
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
    expect(listbox).toHaveClass("top-full");
    expect(listbox).not.toHaveClass("bottom-full");

    fireEvent.click(screen.getByRole("option", { name: /A1-02/ }));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
