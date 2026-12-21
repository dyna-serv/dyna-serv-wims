// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RolePreviewPanel } from "../RolePreviewPanel";
import { getRolePreviewGrants } from "@/app/(authenticated)/role-preview/actions";
import type { Grant } from "@/lib/rbac/session";

vi.mock("@/app/(authenticated)/role-preview/actions", () => ({
  getRolePreviewGrants: vi.fn(),
}));

const supervisorGrants: Grant[] = [
  { resource: "receiving", action: "view", scopeKind: "global" },
  { resource: "users", action: "read", scopeKind: "global" },
];

describe("RolePreviewPanel", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows role-filtered route structure without linking to protected pages", async () => {
    vi.mocked(getRolePreviewGrants).mockResolvedValue({
      ok: true,
      grants: [{ resource: "receiving", action: "view", scopeKind: "global" }],
    });
    render(<RolePreviewPanel myViewGrants={supervisorGrants} onClose={() => undefined} />);

    expect(screen.getByText("Preview Mode — Read Only")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "View as role" }), {
      target: { value: "warehouse_staff" },
    });
    expect(await screen.findByRole("button", { name: "Receiving" })).toBeInTheDocument();
    await waitFor(() => expect(getRolePreviewGrants).toHaveBeenCalledWith("warehouse_staff"));
    expect(screen.queryByRole("link", { name: "Receiving" })).not.toBeInTheDocument();
    expect(screen.getByText("Actions disabled")).toBeInTheDocument();
    expect(screen.getByText(/actual page, records, server actions, and forms are not loaded/i)).toBeInTheDocument();
  });

  it("returns to My View when the Supervisor option is selected", async () => {
    vi.mocked(getRolePreviewGrants).mockResolvedValue({ ok: true, grants: [] });
    render(<RolePreviewPanel myViewGrants={supervisorGrants} onClose={() => undefined} />);

    fireEvent.change(screen.getByRole("combobox", { name: "View as role" }), {
      target: { value: "administrator" },
    });
    await waitFor(() => expect(getRolePreviewGrants).toHaveBeenCalledWith("administrator"));
    fireEvent.change(screen.getByRole("combobox", { name: "View as role" }), {
      target: { value: "supervisor" },
    });

    expect(await screen.findByRole("button", { name: "Receiving" })).toBeInTheDocument();
  });
});
