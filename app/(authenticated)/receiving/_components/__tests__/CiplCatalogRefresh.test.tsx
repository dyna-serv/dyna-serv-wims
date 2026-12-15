// @vitest-environment jsdom
import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CiPlImportModal } from "../CiPlImportModal";

const mocks = vi.hoisted(() => ({ upload: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/actions/receiving", () => ({ uploadAndParseCiplDocument: mocks.upload }));
vi.mock("@/lib/actions/cipl-item-options", () => ({ refreshCiplItemOptions: mocks.refresh }));
vi.mock("@/components/ui/Modal", () => ({ Modal: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/tables/DataTable", () => ({ DataTable: () => null }));

describe("CIPL catalog refresh", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.upload.mockResolvedValue({
      ok: true, parseResult: { ok: true, fileName: "cipl.csv", header: {}, rows: [], errors: [], warnings: [] },
    });
  });

  it("passes refreshed organization items to the parent form", async () => {
    const items = [{ id: "new-item", defaultSupplierPartyId: "org-1" }];
    mocks.refresh.mockResolvedValue({ ok: true, items });
    const onCatalogRefresh = vi.fn();
    const { container } = render(<CiPlImportModal wrrId="wrr" vendorPartyId="org-1" itemOptions={[]} onCatalogRefresh={onCatalogRefresh} onClose={vi.fn()} onApply={vi.fn()} />);
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(["test"], "cipl.csv")] } });
    fireEvent.click(await screen.findByRole("button", { name: "Refresh item catalog" }));
    await waitFor(() => expect(onCatalogRefresh).toHaveBeenCalledWith(items));
    expect(mocks.refresh).toHaveBeenCalledWith("org-1");
    expect(screen.getByRole("status")).toHaveTextContent("catalog was refreshed");
  });

  it("keeps the current catalog and reports a failed refresh", async () => {
    mocks.refresh.mockResolvedValue({ ok: false });
    const onCatalogRefresh = vi.fn();
    const { container } = render(<CiPlImportModal wrrId="wrr" vendorPartyId="org-1" itemOptions={[]} onCatalogRefresh={onCatalogRefresh} onClose={vi.fn()} onApply={vi.fn()} />);
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(["test"], "cipl.csv")] } });
    fireEvent.click(await screen.findByRole("button", { name: "Refresh item catalog" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("could not be refreshed"));
    expect(onCatalogRefresh).not.toHaveBeenCalled();
  });
});
