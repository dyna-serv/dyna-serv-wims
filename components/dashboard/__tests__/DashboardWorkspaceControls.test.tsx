// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode, SelectHTMLAttributes } from "react";
import { CustomizableDashboard } from "../CustomizableDashboard";
import { DEFAULT_DASHBOARD_CONFIGURATION } from "@/lib/dashboard/config";
import { upgradeDashboardWorkspace } from "@/lib/dashboard/workspace";
import { saveDashboardWorkspace } from "@/lib/actions/dashboard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/actions/dashboard", () => ({
  saveDashboardConfiguration: vi.fn(), resetDashboardConfiguration: vi.fn(),
  saveDashboardWorkspace: vi.fn(async () => ({ ok: false, error: "unavailable" })),
}));
// Native select behavior keeps this dashboard workflow test focused on saved
// view application and persistence; SearchableSelect interaction is tested separately.
vi.mock("@/components/ui/SearchableSelect", () => ({
  SearchableSelect: ({ children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) => <select {...props}>{children}</select>,
}));
vi.mock("../DashboardGridEditor", () => ({ DashboardGridEditor: ({ children }: { children: ReactNode }) => <div>{children}</div> }));

function renderWorkspace() {
  const configuration = {
    ...DEFAULT_DASHBOARD_CONFIGURATION,
    widgets: [
      { instanceId: "notes", widgetKey: "announcement" as const, displayTitle: "Notes", layout: { x: 0, y: 0, w: 12, h: 3 }, settings: {} },
      { instanceId: "movement", widgetKey: "movement-trend" as const, displayTitle: "Movement", layout: { x: 0, y: 3, w: 12, h: 6 }, settings: {} },
    ],
  };
  const workspace = upgradeDashboardWorkspace(configuration);
  workspace.layouts.push({ ...workspace.layouts[0]!, id: "inventory", name: "Inventory" });
  workspace.views.push({ id: "today", name: "Today", filters: { dateRange: "today" } });
  render(<CustomizableDashboard configuration={configuration} workspace={workspace} updatedAt={null} canCustomize
    hasReceivingAccess hasPickListAccess hasReportingAccess openWrrs={0} openPickLists={0} recentActivity={[]} />);
  return workspace;
}

describe("daily productivity R2/R3/R7 — workspace controls", () => {
  it("shows personal layouts and saved views only after entering edit mode", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    expect(screen.queryByLabelText("Dashboard layout")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    expect(screen.getByLabelText("Dashboard layout")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New layout" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save view" })).toBeInTheDocument();
    expect(screen.getByLabelText("Apply saved view")).toBeInTheDocument();
  });

  it("confirms before switching layouts with a dirty draft", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    await user.click(screen.getByRole("button", { name: "More options for Notes" }));
    await user.click(screen.getByRole("button", { name: "Pin widget" }));
    fireEvent.change(screen.getByLabelText("Dashboard layout"), { target: { value: "inventory" } });
    const dialog = screen.getByRole("dialog", { name: /unsaved|switch/i });
    await user.click(within(dialog).getByRole("button", { name: /cancel/i }));
    expect(screen.getByLabelText("Dashboard layout")).not.toHaveValue("inventory");
  });

  it("applies saved filters only to compatible widgets and persists pins", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    fireEvent.change(screen.getByLabelText("Apply saved view"), { target: { value: "today" } });
    await user.click(screen.getByRole("button", { name: "More options for Notes" }));
    await user.click(screen.getByRole("button", { name: "Pin widget" }));
    await user.click(screen.getByRole("button", { name: "Save Changes" }));
    const saved = vi.mocked(saveDashboardWorkspace).mock.lastCall?.[0];
    const workspace = saved as ReturnType<typeof upgradeDashboardWorkspace>;
    const layout = workspace.layouts.find((entry) => entry.id === workspace.activeLayoutId)!;
    expect(layout.pinnedWidgetIds).toContain("notes");
    expect(layout.configuration.widgets.find((widget) => widget.instanceId === "movement")?.settings)
      .toMatchObject({ dateRange: "today" });
    expect(layout.configuration.widgets.find((widget) => widget.instanceId === "notes")?.settings)
      .not.toHaveProperty("dateRange");
  });

  it("renames the active layout without losing its widgets", async () => {
    const user = userEvent.setup();
    const initial = renderWorkspace();
    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    await user.click(screen.getByRole("button", { name: "Rename layout" }));
    const dialog = screen.getByRole("dialog");
    const name = within(dialog).getByLabelText("Name");
    await user.clear(name);
    await user.type(name, "Morning shift");
    await user.click(within(dialog).getByRole("button", { name: /save|rename/i }));
    await user.click(screen.getByRole("button", { name: "Save Changes" }));
    const saved = vi.mocked(saveDashboardWorkspace).mock.lastCall?.[0] as ReturnType<typeof upgradeDashboardWorkspace>;
    const layout = saved.layouts.find((entry) => entry.id === saved.activeLayoutId)!;
    expect(layout.name).toBe("Morning shift");
    expect(layout.configuration.widgets).toEqual(initial.layouts[0]!.configuration.widgets);
  });

  it("deletes the active layout after confirmation and selects a remaining layout", async () => {
    const user = userEvent.setup();
    const initial = renderWorkspace();
    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    await user.click(screen.getByRole("button", { name: "Delete layout" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /delete/i }));
    await user.click(screen.getByRole("button", { name: "Save Changes" }));
    const saved = vi.mocked(saveDashboardWorkspace).mock.lastCall?.[0] as ReturnType<typeof upgradeDashboardWorkspace>;
    expect(saved.layouts.some((entry) => entry.id === initial.activeLayoutId)).toBe(false);
    expect(saved.activeLayoutId).toBe("inventory");
    expect(saved.layouts.map((entry) => entry.id)).toContain(saved.activeLayoutId);
  });

  it("prevents deleting the last personal layout", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    await user.click(screen.getByRole("button", { name: "Delete layout" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /delete/i }));
    expect(screen.getByRole("button", { name: "Delete layout" })).toBeDisabled();
    expect(screen.getByLabelText("Dashboard layout")).toHaveValue("inventory");
  });

  it("prompts before creating a layout with unsaved changes and preserves the draft on cancel", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    await user.click(screen.getByRole("button", { name: "More options for Notes" }));
    await user.click(screen.getByRole("button", { name: "Pin widget" }));
    await user.click(screen.getByRole("button", { name: "New layout" }));
    const create = screen.getByRole("dialog", { name: /new dashboard layout/i });
    await user.type(within(create).getByLabelText("Name"), "Morning shift");
    await user.click(within(create).getByRole("button", { name: "Create layout" }));
    const confirm = screen.getByRole("dialog", { name: /switch dashboard layout/i });
    expect(within(confirm).getByRole("button", { name: "Save and switch" })).toBeInTheDocument();
    expect(within(confirm).getByRole("button", { name: "Discard and switch" })).toBeInTheDocument();
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Save Changes" }));
    const saved = vi.mocked(saveDashboardWorkspace).mock.lastCall?.[0] as ReturnType<typeof upgradeDashboardWorkspace>;
    expect(saved.layouts).toHaveLength(2);
    expect(saved.layouts.find((layout) => layout.id === saved.activeLayoutId)?.pinnedWidgetIds).toContain("notes");
  });
});
