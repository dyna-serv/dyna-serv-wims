import { describe, expect, it } from "vitest";
import { closeFullyReceivedWrr } from "../wrr-completion";

type Statement = { sql: string; params: unknown[] };

function transaction(lines: Array<Record<string, unknown>>, staged = false) {
  const statements: Statement[] = [];
  const tx = {
    execute: async (statement: unknown) => {
      const query = statement as Statement;
      statements.push(query);
      if (query.sql.includes("FROM public.receiving_pallet_drafts WHERE")) return staged ? [{ pending: 1 }] : [];
      if (query.sql.includes("FROM public.receiving_pallet_scans s")) return [];
      if (query.sql.includes("FROM public.wrr_items wi LEFT JOIN public.items")) return lines;
      if (query.sql.startsWith("UPDATE public.wrr_documents")) return [{ id: query.params[0] }];
      return [];
    },
  };
  return { tx, statements };
}

describe("exact mixed-pallet WRR closeout", () => {
  const wrrId = "11111111-1111-4111-8111-111111111111";
  const userId = "22222222-2222-4222-8222-222222222222";

  it("leaves a WRR open while another pallet is staged", async () => {
    const { tx, statements } = transaction([], true);
    expect(await closeFullyReceivedWrr(tx, wrrId, userId)).toBe(false);
    expect(statements.some((entry) => entry.sql.startsWith("UPDATE"))).toBe(false);
  });

  it("leaves a partial WRR open even after one pallet was posted", async () => {
    const { tx, statements } = transaction([{ id: "line-1", expected_qty: 10, expected_carton_count: 10, spq: 1, scanned_qty: 0, committed_at: null, received: 6 }]);
    expect(await closeFullyReceivedWrr(tx, wrrId, userId)).toBe(false);
    expect(statements.some((entry) => entry.sql.startsWith("UPDATE"))).toBe(false);
  });

  it("closes only after every expected carton is posted, including mixed-item pallets", async () => {
    const { tx, statements } = transaction([
      { id: "line-1", expected_qty: 6, expected_carton_count: 6, spq: 1, scanned_qty: 0, committed_at: null, received: 6, inspection: false },
      { id: "line-2", expected_qty: 12, expected_carton_count: 4, spq: 3, scanned_qty: 0, committed_at: null, received: 4, inspection: true },
    ]);
    expect(await closeFullyReceivedWrr(tx, wrrId, userId)).toBe(true);
    const lineUpdates = statements.filter((entry) => entry.sql.startsWith("UPDATE public.wrr_items"));
    expect(lineUpdates.map((entry) => entry.params[3])).toEqual(["store", "inspect"]);
    expect(lineUpdates[0].params[1]).toEqual(expect.any(String));
    expect(Number.isNaN(Date.parse(String(lineUpdates[0].params[1])))).toBe(false);
    expect(statements.at(-1)?.sql).toContain("status='confirmed'");
    expect(statements.at(-1)?.params[1]).toBe(lineUpdates[0].params[1]);
    expect(statements.at(-1)?.params[2]).toBe(userId);
  });
});
