// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BoxQuantityControl, capBoxesInput } from "../BoxQuantityControl";

describe("Pick List box quantity control", () => {
  it("caps entered quantities to available whole boxes", () => {
    expect(capBoxesInput("116", 50)).toBe("50");
    expect(capBoxesInput("12.9", 50)).toBe("12");
    expect(capBoxesInput("", 50)).toBe("");
    expect(capBoxesInput("100", 0)).toBe("0");
  });

  it("replaces the spinner with accessible minus and plus controls capped at stock", () => {
    const onChange = vi.fn();
    render(<BoxQuantityControl itemNumber={1} value="4" maximum={5} disabled={false} onChange={onChange} />);

    const input = screen.getByRole("textbox", { name: "Qty (Boxes)" });
    expect(input).toHaveAttribute("inputmode", "numeric");
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Decrease boxes for item 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Increase boxes for item 1" }));
    expect(onChange.mock.calls).toEqual([["3"], ["5"]]);
  });

  it("disables increment when the available quantity has been reached", () => {
    render(<BoxQuantityControl itemNumber={1} value="5" maximum={5} disabled={false} onChange={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Increase boxes for item 1" })).toBeDisabled();
  });
});
