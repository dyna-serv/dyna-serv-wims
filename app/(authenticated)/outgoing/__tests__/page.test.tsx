import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("Outgoing queue routing", () => {
  it("keeps picking, dispatch, and ledger in distinct tabs with status-specific queries", async () => {
    const source = readFileSync(new URL("../page.tsx", import.meta.url), "utf8");
    expect(source).toContain('type TabKey = "picking" | "dispatch" | "ledger"');
    expect(source).toContain('status: "for_picking"');
    expect(source).toContain('status: ["pending_dispatch_approval", "for_dispatch"]');
    expect(source).toContain("OutgoingLedgerTab");
  });
});
