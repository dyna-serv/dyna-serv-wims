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

  it("shows a Receiving-style landing page and concise details for each stage", () => {
    const source = workflowSource();
    expect(source).toContain('const steps = ["Scan", "Verify", "Complete"]');
    expect(source).toContain('const stepDetails = ["Confirm source pallets", "Review picked quantities", "Post dispatch"]');
    expect(source).toContain("Dispatch details");
    expect(source).toContain("Continue dispatch");
    expect(source).toContain("Picked cartons");
    expect(source).toContain("Picked units");
  });

  it("retains and filters verified source IDs for the current browser session", () => {
    const source = workflowSource();
    expect(source).toContain("sessionStorage.getItem(`dispatch-workflow:${pickListId}`)");
    expect(source).toContain("sessionStorage.setItem(`dispatch-workflow:${pickListId}`");
    expect(source).toContain("currentSources.has(normalize(id))");
    expect(source).toContain("sessionStorage.removeItem(`dispatch-workflow:${pickListId}`)");
  });

  it("keeps the final server-side exact source verification before dispatch", () => {
    const source = pageSource();
    expect(source).toContain("expectedSourceIds.size !== verifiedSourceIds.size");
    expect(source).toContain("dispatchPickList(");
  });

  it("routes a successful QR dispatch directly to the Outgoing Ledger", () => {
    expect(pageSource()).toContain('redirect("/outgoing?tab=ledger&dispatch=confirmed")');
  });
});
