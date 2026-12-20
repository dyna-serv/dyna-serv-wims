// @vitest-environment jsdom

import { useState } from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DatePickerField } from "@/components/ui/DatePickerField";

function Harness({ initialValue = "" }: { initialValue?: string }) {
  const [value, setValue] = useState(initialValue);
  return (
    <div>
      <span id="manufacture-label">Manufacture date</span>
      <DatePickerField
        id="manufacture-date"
        labelId="manufacture-label"
        name="manufactureDate"
        value={value}
        onChange={setValue}
      />
    </div>
  );
}

describe("DatePickerField", () => {
  it("renders an accessible date field and preserves its submitted ISO value", () => {
    render(<Harness initialValue="2021-10-27" />);

    expect(screen.getByRole("spinbutton", { name: /month.*manufacture date/i })).toBeInTheDocument();
    expect(screen.getAllByDisplayValue("2021-10-27")[0]).toHaveAttribute("name", "manufactureDate");
    expect(screen.getByRole("button", { name: /manufacture date/i })).toBeInTheDocument();
  });

  it("opens the calendar at the selected date and marks that date selected", async () => {
    const user = userEvent.setup();
    render(<Harness initialValue="2021-10-27" />);

    await user.click(screen.getByRole("button", { name: /manufacture date/i }));

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("gridcell", { selected: true })).toBeInTheDocument();
  });

  it("allows selecting a calendar date and reports an ISO date value", async () => {
    const user = userEvent.setup();
    render(<Harness initialValue="2021-10-27" />);

    await user.click(screen.getByRole("button", { name: /manufacture date/i }));
    await user.click(screen.getByRole("button", { name: /october 28, 2021/i }));

    expect(screen.getAllByDisplayValue("2021-10-28")[0]).toHaveAttribute("name", "manufactureDate");
  });
});
