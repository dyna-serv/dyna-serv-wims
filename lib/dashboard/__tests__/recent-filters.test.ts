import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { listRecentWrrDocuments } from "@/lib/db/queries/receiving";
import { listRecentPickLists } from "@/lib/db/queries/withdrawals";

function createQueryStub() {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const method of ["from", "leftJoin", "where", "orderBy"]) chain[method] = vi.fn(() => chain);
  chain.limit = vi.fn().mockResolvedValue([]);
  return { db: { select: vi.fn(() => chain) }, chain };
}

describe("dashboard recent-widget query filters", () => {
  it("applies bounded date, organization, model, location, order, and row limit to recent outgoing", async () => {
    const { db, chain } = createQueryStub();
    await listRecentPickLists(db as never, {
      dateRange: "30d",
      timeZone: "UTC",
      locationId: "11111111-1111-4111-8111-111111111111",
      organizationId: "22222222-2222-4222-8222-222222222222",
      inventoryModel: "trading",
      recordLimit: 30,
      sortOrder: "oldest",
    });
    const compiled = new PgDialect().sqlToQuery(chain.where.mock.calls[0]?.[0]);
    const ordering = new PgDialect().sqlToQuery(chain.orderBy.mock.calls[0]?.[0]).sql;

    expect(compiled.params).toContain("11111111-1111-4111-8111-111111111111");
    expect(compiled.params).toContain("22222222-2222-4222-8222-222222222222");
    expect(compiled.params).toContain("trading");
    expect(compiled.sql).toContain('"pick_lists"."created_at"');
    expect(compiled.sql).toContain('"pick_lists"."customer_party_id"');
    expect(compiled.sql).toContain('"pick_lists"."flow_type"');
    expect(compiled.sql).toContain('"pick_list_items"."location_id"');
    expect(ordering).toContain('"created_at" asc');
    expect(chain.limit).toHaveBeenCalledWith(30);
  });

  it("applies the receiving vendor Organization, date, model, and bounded newest order", async () => {
    const { db, chain } = createQueryStub();
    await listRecentWrrDocuments(db as never, {
      dateRange: "7d",
      timeZone: "UTC",
      organizationId: "22222222-2222-4222-8222-222222222222",
      inventoryModel: "vmi",
      recordLimit: 50,
      sortOrder: "newest",
    });
    const compiled = new PgDialect().sqlToQuery(chain.where.mock.calls[0]?.[0]);
    const ordering = new PgDialect().sqlToQuery(chain.orderBy.mock.calls[0]?.[0]).sql;

    expect(compiled.params).toContain("22222222-2222-4222-8222-222222222222");
    expect(compiled.params).toContain("vmi");
    expect(compiled.sql).toContain('"wrr_documents"."created_at"');
    expect(compiled.sql).toContain('"wrr_documents"."vendor_party_id"');
    expect(compiled.sql).toContain('"wrr_documents"."flow_type"');
    expect(ordering).toContain('"created_at" desc');
    expect(chain.limit).toHaveBeenCalledWith(50);
  });
});
