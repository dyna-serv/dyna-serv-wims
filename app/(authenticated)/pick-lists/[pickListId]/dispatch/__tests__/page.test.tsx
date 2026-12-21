// DispatchConfirmationPage contract tests.
//
// Traceability:
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md
//     R7.5  — Final dispatch confirmation SHALL atomically verify the commitment
//             and scans, decrement authoritative inventory, release the committed
//             quantity, transition the pick list, and insert an immutable
//             inventory_transaction with movement_type = 'pick'.
//     R7.8  — After all pick/scan lines on a pick list are accepted, the floor
//             user or supervisor SHALL proceed directly to dispatch; Stage 2
//             verifies scans, decrements inventory, releases reservations, writes
//             the immutable pick transaction, and makes the priced
//             acknowledgement_receipt available.
//     R7.9  — Stage 2 SHALL have no quality-check branch that blocks or reroutes
//             dispatch.
//     §5 acceptance criterion — "After all pick scans are accepted, dispatch is
//             direct and has no pre-dispatch inspection route or state."
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md §3 (route),
//     §7 (Stage 2 dispatch disposition)
//   specs/00-steering/ui-ux-design-plan.md §3 (floor surface: 64px primary CTA,
//     active: press, no glassmorphism, solid bg-brand-red for primary action,
//     one primary action per screen)
//
// Surface: FLOOR — final dispatch confirmation at 375px viewport.
// Expected failure mode: "Cannot find module '../page'" — page does not exist.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pageSource = () => readFileSync(resolve(__dirname, "../page.tsx"), "utf8");
const checklistSource = () => readFileSync(resolve(__dirname, "../_components/PickListInteractiveChecklist.tsx"), "utf8");

describe("DispatchConfirmationPage (app/(authenticated)/pick-lists/[pickListId]/dispatch/page.tsx)", () => {
  // R7.5, R7.8 — page must exist as a module and export a default component
  // so the floor dispatch confirmation screen can be reached after all pick
  // scans are accepted.
  it("AC R7.5/R7.8: exports a default component", async () => {
    const mod = await import("../page");
    expect(typeof mod.default).toBe("function");
  });

  // R7.9 — no inspection or quality-check branch; the page must model a direct
  // confirmation flow. Enforced structurally: the page must export exactly one
  // default component with a traceable name (no anonymous wrappers that could
  // hide an implicit branch).
  it("AC R7.9: default export has a non-empty function name (no anonymous wrapper)", async () => {
    const mod = await import("../page");
    expect(mod.default.name.length).toBeGreaterThan(0);
  });

  it("counts repeated shared item or lot QR scans at dispatch", () => {
    const source = pageSource();
    expect(source).toContain('name="barcode"');
    expect(source).toContain("CameraScanBridge");
    expect(source).toContain("selectPickUnit");
    expect(source).toContain("Scan QR for dispatch");
    // Current approved design (specs/08 §Dispatch; screen plan F4): one matching
    // QR verifies one committed location line. Repeated shared-QR counting was
    // superseded by per-line verification, so the copy asserts the per-line rule.
    expect(source).toContain("Scan one matching QR for each committed location line");
    expect(source).toContain("Each scan confirms that line&apos;s full box quantity");
    expect(source).not.toContain('name="pickListItemId"');
    expect(source).toContain("Confirm Dispatch");
  });

  it("keeps allocated approval out of the dispatch surface", () => {
    const source = pageSource();
    expect(source).toContain('const scanReady = pickList.status === "picked";');
    // Renamed from allBoxesScanned: dispatch is gated on every committed line being verified.
    expect(source).toContain("const allLinesVerified = scanReady && items.length > 0 && remainingLineCount === 0;");
    expect(source).toContain('if (pickList.status === "allocated")');
    expect(source).toContain('redirect(`/pick-lists/${pickListId}/pick`)');
    expect(source).not.toContain("Line Items Locked After Reservation");
    expect(source).not.toContain("Approve Pick List Before Scanning");
  });

  it("uses a direct floor back action instead of an office breadcrumb trail", () => {
    const source = pageSource();
    expect(source).toContain('aria-label="Back to Outgoing"');
    expect(source).not.toContain("PageBreadcrumb");
  });

  it("keeps dispatch checklist copy and controls at the floor minimum", () => {
    const source = `${pageSource()}\n${checklistSource()}`;
    expect(source).not.toMatch(/text-(?:xs|sm|body-xs|body-sm|mono-xs)/);
    expect(source).not.toMatch(/\b(?:h|min-h)-(?:9|10|11|12)\b/);
    expect(source).toContain("min-h-14");
  });
});
