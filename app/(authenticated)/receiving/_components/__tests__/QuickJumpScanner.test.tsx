// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { QuickJumpScanner } from "../QuickJumpScanner";

vi.mock("@/components/barcode/MobileQRScanner", () => ({
  MobileQRScanner: ({ onScan }: { onScan: (value: string) => void }) => (
    <button type="button" onClick={() => onScan("WRR-123")}>Simulate camera scan</button>
  ),
}));

describe("QuickJumpScanner", () => {
  it("keeps the entered reference and explains a failed lookup", async () => {
    const action = vi.fn(async (_previous: { message: string }, _data: FormData) => ({ message: "No WRR matches that number. Check the label and scan or enter it again." }));
    render(<QuickJumpScanner action={action} />);
    const input = screen.getByLabelText("WRR number");
    fireEvent.change(input, { target: { value: "WRR-404" } });
    fireEvent.click(screen.getByRole("button", { name: "Open WRR" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/No WRR matches/);
    expect(input).toHaveValue("WRR-404");
    expect(action.mock.calls[0][1].get("wrrNumber")).toBe("WRR-404");
  });

  it("submits a camera scan through the same lookup", async () => {
    const action = vi.fn(async (_previous: { message: string }, _data: FormData) => ({ message: "Check the label." }));
    render(<QuickJumpScanner action={action} />);
    fireEvent.click(screen.getByRole("button", { name: "Scan with Camera" }));
    fireEvent.click(screen.getByRole("button", { name: "Simulate camera scan" }));
    await waitFor(() => expect(action).toHaveBeenCalled());
    expect(action.mock.calls[0][1].get("wrrNumber")).toBe("WRR-123");
  });
});
