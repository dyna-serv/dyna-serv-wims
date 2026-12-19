import { afterAll, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { normalizeDatabaseConnectionString } from "@/lib/db/connection-string";

vi.mock("@/app/(authenticated)/settings/security/actions", () => ({
  verifyFloorNetworkAccess: vi.fn(async () => ({ allowed: true })),
}));

const databaseUrl = process.env.DATABASE_URL_RUNTIME
  ? normalizeDatabaseConnectionString(process.env.DATABASE_URL_RUNTIME, process.env.RECEIVING_TEST_POOLER === "transaction")
  : undefined;
const draftId = process.env.RECEIVING_TEST_DRAFT_ID ?? "";
const keepAllocations = process.env.RECEIVING_TEST_KEEP_ALLOCATIONS === "1";
const sql = databaseUrl ? postgres(databaseUrl, { prepare: false, max: 1, connect_timeout: 10 }) : null;

afterAll(async () => {
  await sql?.end();
});

describe("receiving pallet commit rollback integration", () => {
  it.skipIf(!sql || !draftId || process.env.RECEIVING_TEST_REAL_POOL !== "1")("runs the deployed transaction adapter but rolls back instead of posting", async () => {
    const { commitReceivingPalletDraft } = await import("../receiving-pallet-drafts");
    const { rlsPool } = await import("@/lib/db/rls-pool");
    const seed = (await sql!`SELECT id,pallet_id,created_by FROM public.receiving_pallet_drafts WHERE id=${draftId} AND status='staged'`)[0];
    expect(seed).toBeTruthy();
    const allocations = await sql!`SELECT a.draft_content_id,a.location_id,a.carton_count,l.label
      FROM public.receiving_pallet_draft_allocations a JOIN public.locations l ON l.id=a.location_id WHERE a.draft_id=${draftId}`;
    const resolver: RequestAuthorizationResolver = { getContext: async () => ({ kind: "authorized", context: {
      userId: String(seed.created_by), profileStatus: "active", activeRoleKeys: ["warehouse_staff"],
      grants: [{ resource: "receiving", action: "confirm", scopeKind: "global" }, { resource: "items", action: "read", scopeKind: "global" }], partyScopes: [],
    } }) };
    const result = await commitReceivingPalletDraft(resolver, {
      draftId, scannedPalletId: String(seed.pallet_id), idempotencyKey: "d5b6a852-b31f-4e9f-8a2f-ec237cfb3ac0", placementConfirmed: true,
      verifiedAllocations: allocations.map(a => ({ draftContentId: String(a.draft_content_id), locationId: String(a.location_id), locationLabel: String(a.label), cartonCount: Number(a.carton_count) })),
    }, {
      getAuthenticatedSession: async () => ({ userId: String(seed.created_by) }),
      pool: { connect: async () => { const conn = await rlsPool.connect(); return { ...conn, commit: async () => conn.rollback() }; } },
    });
    expect(result).toMatchObject({ ok: true, palletId: seed.pallet_id });
    const after = (await sql!`SELECT status FROM public.receiving_pallet_drafts WHERE id=${draftId}`)[0];
    expect(after.status).toBe("staged");
  });
  it.skipIf(!sql || !draftId)("commits and replays a staged pallet inside a rolled-back transaction", async () => {
    const { commitReceivingPalletDraft } = await import("../receiving-pallet-drafts");
    const seed = (await sql!`
      SELECT d.id, d.pallet_id, d.created_by, d.wrr_id,
        COALESCE(sum(a.carton_count), 0)::int AS cartons,
        COALESCE(sum(a.carton_count * a.unit_cbm), 0)::numeric AS cbm
      FROM public.receiving_pallet_drafts d
      JOIN public.wrr_documents w ON w.id = d.wrr_id
      LEFT JOIN public.receiving_pallet_draft_allocations a ON a.draft_id = d.id
      WHERE d.id = ${draftId} AND d.status = 'staged' AND w.status = 'receiving_in_progress'
      GROUP BY d.id, d.pallet_id, d.created_by, d.wrr_id
    `)[0];
    expect(seed, "RECEIVING_TEST_DRAFT_ID must be a staged draft on an open WRR").toBeTruthy();

    const allocationRows = await sql!`
      SELECT a.draft_content_id, a.carton_count, a.location_id
      FROM public.receiving_pallet_draft_allocations a
      WHERE a.draft_id = ${draftId}
      ORDER BY a.draft_content_id
    `;
    expect(allocationRows.length).toBeGreaterThan(0);

    const target = (await sql!`
      SELECT l.id, l.label
      FROM public.locations l
      WHERE l.is_active AND l.location_type = 'storage'
        AND (l.max_cbm_capacity <= 0 OR l.max_cbm_capacity >= ${seed.cbm})
        AND NOT EXISTS (
          SELECT 1 FROM public.pallets p
          WHERE p.status = 'active'
            AND (p.location_id = l.id OR EXISTS (
              SELECT 1 FROM public.pallet_location_allocations a
              WHERE a.pallet_uuid = p.id AND a.location_id = l.id
            ))
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.receiving_pallet_draft_allocations a
          JOIN public.receiving_pallet_drafts d ON d.id = a.draft_id
          WHERE a.location_id = l.id AND d.status = 'staged' AND d.id <> ${draftId}
        )
      ORDER BY l.label LIMIT 1
    `)[0];
    if (!keepAllocations) expect(target, "development database must have a free storage location").toBeTruthy();

    await sql!.begin(async (outer) => {
      let savepoint = 0;
      const rollbackOnlyDeps = {
        getAuthenticatedSession: async () => ({ userId: String(seed.created_by) }),
        pool: {
          connect: async () => {
            const savepointName = `receiving_commit_${++savepoint}`;
            await outer.unsafe(`SAVEPOINT ${savepointName}`);
            const tx = {
              execute: async (statement: unknown) => {
                const query = statement as { sql: string; params?: unknown[] };
                return outer.unsafe(query.sql, (query.params ?? []) as never);
              },
            };
            return {
              begin: async () => tx,
              commit: async () => { await outer.unsafe(`RELEASE SAVEPOINT ${savepointName}`); },
              rollback: async () => {
                await outer.unsafe(`ROLLBACK TO SAVEPOINT ${savepointName}`);
                await outer.unsafe(`RELEASE SAVEPOINT ${savepointName}`);
              },
              release: () => undefined,
            };
          },
        },
      };
      await outer.unsafe(
        "SELECT set_config('request.jwt.claims', $1, true)",
        [JSON.stringify({ sub: seed.created_by })],
      );
      if (!keepAllocations) await outer`
        UPDATE public.receiving_pallet_draft_allocations
        SET location_id = ${target.id}, updated_at = now()
        WHERE draft_id = ${draftId}
      `;
      const refreshed = await outer`
        SELECT a.draft_content_id, a.carton_count, a.location_id, l.label
        FROM public.receiving_pallet_draft_allocations a
        JOIN public.locations l ON l.id = a.location_id
        WHERE a.draft_id = ${draftId}
        ORDER BY a.draft_content_id
      `;
      const verifiedAllocations = refreshed.map((row) => ({
        draftContentId: String(row.draft_content_id),
        locationId: String(row.location_id),
        locationLabel: String(row.label),
        cartonCount: Number(row.carton_count),
      }));
      const input = {
        draftId: String(seed.id),
        scannedPalletId: String(seed.pallet_id),
        idempotencyKey: "a918209a-bd32-4a38-bf2f-d287d9f669bf",
        placementConfirmed: true,
        verifiedAllocations,
      };
      const resolver: RequestAuthorizationResolver = {
        getContext: async () => ({ kind: "authorized", context: {
          userId: String(seed.created_by), profileStatus: "active", activeRoleKeys: ["warehouse_staff"],
          grants: [
            { resource: "receiving", action: "confirm", scopeKind: "global" },
            { resource: "items", action: "read", scopeKind: "global" },
          ], partyScopes: [],
        } }),
      };

      await outer.unsafe(`
        CREATE FUNCTION pg_temp.fail_receiving_transaction_for_test()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'rollback-only receiving integration fault'; END;
        $$;
        CREATE TRIGGER receiving_rollback_only_test_failure
        BEFORE INSERT ON public.inventory_transactions
        FOR EACH ROW EXECUTE FUNCTION pg_temp.fail_receiving_transaction_for_test();
      `);
      const failed = await commitReceivingPalletDraft(resolver, input, rollbackOnlyDeps);
      expect(failed).toMatchObject({ ok: false, code: "commit_failed" });
      const afterFailedCommit = await outer`
        SELECT d.status,
          (SELECT count(*)::int FROM public.pallets p WHERE p.pallet_id = ${seed.pallet_id}) AS pallets,
          (SELECT count(*)::int FROM public.receiving_pallet_commits c WHERE c.draft_id = d.id) AS commits
        FROM public.receiving_pallet_drafts d WHERE d.id = ${draftId}
      `;
      expect(afterFailedCommit[0]).toMatchObject({ status: "staged", pallets: 0, commits: 0 });
      await outer.unsafe("DROP TRIGGER receiving_rollback_only_test_failure ON public.inventory_transactions");
      await outer.unsafe("DROP FUNCTION pg_temp.fail_receiving_transaction_for_test()");

      const first = await commitReceivingPalletDraft(resolver, input, rollbackOnlyDeps);
      expect(first).toMatchObject({ ok: true, replayed: false, palletId: seed.pallet_id, cartons: Number(seed.cartons) });
      // Nested savepoint release does not fire deferred constraint triggers.
      // Force the checks that a real outer COMMIT would run before rollback.
      await outer.unsafe("SET CONSTRAINTS ALL IMMEDIATE");

      const replay = await commitReceivingPalletDraft(resolver, input, rollbackOnlyDeps);
      expect(replay).toMatchObject({ ok: true, replayed: true, palletId: seed.pallet_id });

      const persistedInsideTransaction = await outer`
        SELECT (SELECT count(*) FROM public.receiving_pallet_commits WHERE draft_id = ${draftId})::int AS commits,
          (SELECT count(*) FROM public.inventory_units WHERE pallet_ref = (
            SELECT committed_pallet_uuid FROM public.receiving_pallet_drafts WHERE id = ${draftId}
          ))::int AS units
      `;
      expect(persistedInsideTransaction[0]).toMatchObject({ commits: 1, units: Number(seed.cartons) });
      throw new Error("ROLLBACK_RECEIVING_VERIFICATION");
    }).catch((error: Error) => {
      if (error.message !== "ROLLBACK_RECEIVING_VERIFICATION") throw error;
    });

    const afterRollback = await sql!`
      SELECT d.status,
        (SELECT count(*) FROM public.receiving_pallet_commits c WHERE c.draft_id = d.id)::int AS commits,
        (SELECT count(*) FROM public.pallets p WHERE p.pallet_id = d.pallet_id)::int AS pallets
      FROM public.receiving_pallet_drafts d WHERE d.id = ${draftId}
    `;
    const restoredLocations = await sql!`
      SELECT a.location_id FROM public.receiving_pallet_draft_allocations a
      WHERE a.draft_id = ${draftId} ORDER BY a.draft_content_id
    `;
    expect(afterRollback[0]).toMatchObject({ status: "staged", commits: 0, pallets: 0 });
    expect(restoredLocations.map((row) => String(row.location_id)))
      .toEqual(allocationRows.map((row) => String(row.location_id)));

    const { listPalletMonitoring } = await import("@/lib/db/queries/pallet-monitoring");
    const db = drizzle(sql!);
    for (const filter of ["all", "with-stock", "split", "reserved", "inspection"] as const) {
      const result = await listPalletMonitoring(db, { limit: 2, filter, sort: "pallet-asc" });
      expect(result.rows.length).toBeLessThanOrEqual(2);
      expect(result.total).toBeGreaterThanOrEqual(result.rows.length);
      expect(result.summary).toEqual(expect.objectContaining({
        originalPallets: expect.any(Number),
        cartonsOnHand: expect.any(Number),
        splitPallets: expect.any(Number),
        reservedPallets: expect.any(Number),
      }));
    }
  });
});
