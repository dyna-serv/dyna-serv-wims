import { describe, expect, it } from "vitest";
import { closeFullyReceivedWrr } from "../wrr-completion";

function txFor(lines: Array<Record<string, unknown>>, options: { exception?: boolean; shortage?: boolean } = {}) {
  const calls: string[] = [];
  return {
    calls,
    tx: {
      async execute(statement: unknown) {
        const query = statement as { sql: string };
        calls.push(query.sql);
        if (query.sql.includes("receiving_pallet_drafts")) return [];
        if (query.sql.includes("receiving_pallet_scans")) return [];
        if (query.sql.includes("receiving_unexpected_exceptions")) return options.exception ? [{ exists: 1 }] : [];
        if (query.sql.includes("receiving_discrepancies") && !query.sql.includes("SELECT wi.id")) return options.shortage ? [{ exists: 1 }] : [];
        if (query.sql.includes("SELECT wi.id")) return lines;
        if (query.sql.includes("UPDATE public.wrr_documents")) return [{ id: "wrr-1" }];
        return [];
      },
    },
  };
}

const receivedLine = {
  id: "line-1", expected_qty: 50, expected_carton_count: 5, scanned_qty: 5,
  committed_at: null, spq: 10, received: 5, shortage_resolved: false, inspection: false,
};

describe("closeFullyReceivedWrr", () => {
  it("keeps the WRR open while unexpected exceptions remain unresolved", async () => {
    const setup = txFor([receivedLine], { exception: true });
    await expect(closeFullyReceivedWrr(setup.tx, "wrr-1", "user-1")).resolves.toBe(false);
    expect(setup.calls.some((sql) => sql.includes("UPDATE public.wrr_documents"))).toBe(false);
  });

  it("keeps the WRR open while an OS&D shortage is unresolved", async () => {
    const setup = txFor([receivedLine], { shortage: true });
    await expect(closeFullyReceivedWrr(setup.tx, "wrr-1", "user-1")).resolves.toBe(false);
    expect(setup.calls.some((sql) => sql.includes("UPDATE public.wrr_documents"))).toBe(false);
  });

  it("keeps the WRR open while an inbound inspection case or quarantine is pending", async () => {
    const setup = txFor([{ ...receivedLine, inspection: true }]);
    await expect(closeFullyReceivedWrr(setup.tx, "wrr-1", "user-1")).resolves.toBe(false);
    expect(setup.calls.some((sql) => sql.includes("UPDATE public.wrr_documents"))).toBe(false);
  });

  it("closes after a shortage is resolved and the received pallet quantity remains auditable", async () => {
    const setup = txFor([{ ...receivedLine, expected_carton_count: 5, scanned_qty: 4, received: 4, committed_at: "2026-12-21T00:00:00Z", shortage_resolved: true }]);
    await expect(closeFullyReceivedWrr(setup.tx, "wrr-1", "user-1")).resolves.toBe(true);
    expect(setup.calls.some((sql) => sql.includes("UPDATE public.wrr_documents"))).toBe(true);
  });
});
