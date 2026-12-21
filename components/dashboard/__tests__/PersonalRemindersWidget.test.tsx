// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PersonalRemindersWidget } from "../PersonalRemindersWidget";

const mocks = vi.hoisted(() => ({
  list: vi.fn(), create: vi.fn(), update: vi.fn(), complete: vi.fn(), remove: vi.fn(),
  connectivity: "online" as "online" | "offline" | "checking",
}));

vi.mock("@/lib/actions/dashboard-reminders", () => ({
  listPersonalReminders: mocks.list,
  createPersonalReminder: mocks.create,
  updatePersonalReminder: mocks.update,
  setPersonalReminderCompletion: mocks.complete,
  deletePersonalReminder: mocks.remove,
}));
vi.mock("@/lib/shell/use-connectivity", () => ({ useConnectivityStatus: () => mocks.connectivity }));

const row = { id: "reminder-1", title: "Check dock seal", dueDate: "2026-12-20", priority: "high" as const, isComplete: false };

describe("PersonalRemindersWidget", () => {
  beforeEach(() => {
    mocks.connectivity = "online";
    mocks.list.mockReset().mockResolvedValue({ ok: true, data: [row] });
    mocks.create.mockReset(); mocks.update.mockReset(); mocks.complete.mockReset(); mocks.remove.mockReset();
  });

  it("loads self reminders only when online and renders the returned list", async () => {
    render(<PersonalRemindersWidget />);
    expect(await screen.findByText("Check dock seal")).toBeInTheDocument();
    expect(mocks.list).toHaveBeenCalledTimes(1);
    expect(screen.getByText("high priority")).toBeInTheDocument();
    expect(screen.queryByText(/userId|workflow/i)).not.toBeInTheDocument();
  });

  it("does not read or show cached reminders while offline", () => {
    mocks.connectivity = "offline";
    render(<PersonalRemindersWidget />);
    expect(screen.getByRole("alert")).toHaveTextContent(/offline.*unavailable/i);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(screen.queryByText("Check dock seal")).not.toBeInTheDocument();
  });

  it("waits for the authoritative completion response before changing the checkbox", async () => {
    let resolve!: (value: unknown) => void;
    mocks.complete.mockReturnValue(new Promise((done) => { resolve = done; }));
    render(<PersonalRemindersWidget />);
    const checkbox = await screen.findByRole("checkbox", { name: "Mark Check dock seal complete" });
    fireEvent.click(checkbox);
    expect(checkbox).not.toBeChecked();
    expect(mocks.complete).toHaveBeenCalledWith(row.id, true);
    resolve({ ok: true, data: { ...row, isComplete: true } });
    await waitFor(() => expect(checkbox).toBeChecked());
    expect(await screen.findByText("Personal reminder marked complete.")).toBeInTheDocument();
  });

  it("creates a reminder from entered fields using the action's returned row", async () => {
    mocks.create.mockResolvedValue({ ok: true, data: { ...row, title: "Inspect outbound labels", dueDate: null, priority: null } });
    mocks.list.mockResolvedValue({ ok: true, data: [] });
    render(<PersonalRemindersWidget />);
    await screen.findByText("No reminders yet. Add one for yourself.");
    fireEvent.change(screen.getByLabelText("Reminder title"), { target: { value: "Inspect outbound labels" } });
    fireEvent.click(screen.getByRole("button", { name: "Add reminder" }));
    expect(await screen.findByText("Inspect outbound labels")).toBeInTheDocument();
    expect(mocks.create).toHaveBeenCalledWith({ title: "Inspect outbound labels", dueDate: null, priority: null });
  });

  it("keeps the empty list and draft when adding fails, with action-specific feedback", async () => {
    mocks.list.mockResolvedValue({ ok: true, data: [] });
    mocks.create.mockResolvedValue({ ok: false, error: "unavailable" });
    render(<PersonalRemindersWidget />);
    await screen.findByText("No reminders yet. Add one for yourself.");
    const title = screen.getByLabelText("Reminder title");
    fireEvent.change(title, { target: { value: "Call the carrier" } });
    fireEvent.click(screen.getByRole("button", { name: "Add reminder" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The reminder was not added. Try again.");
    expect(title).toHaveValue("Call the carrier");
    expect(screen.getByText("No reminders yet. Add one for yourself.")).toBeInTheDocument();
  });

  it("requires a second explicit action before deleting a reminder", async () => {
    mocks.remove.mockResolvedValue({ ok: true, data: { id: row.id } });
    render(<PersonalRemindersWidget />);
    await screen.findByText("Check dock seal");
    fireEvent.click(screen.getByRole("button", { name: "Delete Check dock seal" }));
    expect(mocks.remove).not.toHaveBeenCalled();
    const confirmation = screen.getByText(/Delete this personal reminder/).parentElement!;
    fireEvent.click(within(confirmation).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith(row.id));
    await waitFor(() => expect(screen.getByText("No reminders yet. Add one for yourself.")).toBeInTheDocument());
  });
});
