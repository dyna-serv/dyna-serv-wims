import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pageSource = () => readFileSync(resolve(__dirname, "../page.tsx"), "utf8");
const workflowSource = () => readFileSync(resolve(__dirname, "../_components/DispatchWorkflow.tsx"), "utf8");

describe("DispatchConfirmationPage", () => {
  it("exports the dispatch route and keeps allocated lists out of dispatch", async () => {
    const mod = await import("../page");
    const source = pageSource();
    expect(mod.default.name).toBe("DispatchConfirmationPage");
    expect(source).toContain('if (pickList.status === "allocated") redirect(`/pick-lists/${pickListId}/pick`)');
    expect(source).toContain('pickList.status !== "for_dispatch"');
    expect(source).toContain("evaluatePalletPickReadiness");
  });

  it("returns to the Dispatch Queue from the breadcrumb", () => {
    expect(pageSource()).toContain('backHref="/outgoing?tab=logistics" backLabel="Dispatch Queue"');
  });

  it("renders one physical confirmation page with the approved pick snapshot", () => {
    const source = workflowSource();
    expect(source).toContain("Dispatch confirmation");
    expect(source).toContain("customerName");
    expect(source).toContain("inventoryModel");
    expect(source).toContain('name="confirmedAllocationIds"');
    expect(source).toContain("Physical cartons match this approved line");
    expect(source).toContain("Cartons to ship");
    expect(source).toContain("Units to ship");
    expect(source).toContain("disabled={!allChecked}");
  });

  it("removes Dispatch scanning while preserving the Picking route", () => {
    const source = workflowSource();
    expect(source).not.toContain("MobileQRScanner");
    expect(source).not.toContain("Camera");
    expect(source).not.toContain("verifiedSourcePalletIds");
    expect(pageSource()).not.toContain("verifySourcePallet");
    expect(pageSource()).toContain('redirect(`/pick-lists/${pickListId}/pick/pallets`)');
  });

  it("shows an expired reservation as blocked instead of approved for dispatch", () => {
    const source = workflowSource();
    expect(source).toContain('"Reservation expired"');
    expect(source).toContain('"Reservation unavailable"');
    expect(source).toContain("disabled={!dispatchApproved}");
    expect(pageSource()).toContain("const reservationExpired = commitment?.status === \"expired\"");
  });

  it("checks the exact physical allocation set in the final server command", () => {
    const source = pageSource();
    expect(source).toContain('formData.getAll("confirmedAllocationIds")');
    expect(source).toContain("{ allocationIds: submittedAllocationIds }");
    expect(source).toContain("dispatchPickList(");
    const actionSource = readFileSync(resolve(__dirname, "../../../../../../lib/actions/withdrawals.ts"), "utf8");
    expect(actionSource).toContain("physicalConfirmation");
    expect(actionSource).toContain('errors: ["physical_check_incomplete"]');
  });

  it("routes a successful confirmed dispatch directly to the Outgoing Ledger", () => {
    expect(pageSource()).toContain('redirect("/outgoing?tab=ledger&dispatch=confirmed")');
  });
});
