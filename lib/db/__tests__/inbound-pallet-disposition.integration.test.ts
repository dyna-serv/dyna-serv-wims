import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres, { type Sql } from "postgres";
import { hasLiveDb } from "./helpers/real-postgres";
import { applyTarget, openChain, type Chain } from "./helpers/phase1-followups";
import { connectionString, NOBODY_ID, seedAuthUsers, seedCapabilityUser, seedPalletFixtures, STAFF_ID, type PalletFixtures } from "./helpers/real-postgres";

const enabled = hasLiveDb;

describe.skipIf(!enabled)("inbound pallet disposition migration (real Postgres)", () => {
  let chain: Chain | undefined;
  let sql: Chain["sql"];
  let fx: PalletFixtures;
  let vendorId: string;
  const resolverId = "00000000-0000-4000-8000-000000000404";
  const administratorId = "00000000-0000-4000-8000-000000000405";
  const cycleCounterId = "00000000-0000-4000-8000-000000000406";
  let sequence = 0;

  beforeAll(async () => {
    chain = await openChain(/^20261221034654_inbound_pallet_inspection_disposition_ledger_and_idempotency\.sql$/, "inbound pallet inspection disposition ledger and idempotency");
    sql = chain.sql;
    const [other] = await sql`INSERT INTO parties (code,name) VALUES ('IPD-OTHER','IPD Other') RETURNING id`;
    await seedAuthUsers(sql, other.id as string);
    fx = await seedPalletFixtures(sql, other.id as string);
    const [vendor] = await sql`SELECT vendor_party_id FROM wrr_documents WHERE wrr_number='WRR-PF-1'`;
    vendorId = vendor.vendor_party_id as string;
    await applyTarget(chain);
    await sql`GRANT USAGE ON SCHEMA auth TO authenticated`;
    await sql`GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated`;
    await seedCapabilityUser(sql, resolverId, "ipd_resolver", [["inspection", "resolve"]]);
    await sql`INSERT INTO auth.users (id) VALUES (${administratorId})`;
    await sql`INSERT INTO user_profiles (id,display_name,status) VALUES (${administratorId},'IPD Administrator','active')`;
    await sql`INSERT INTO user_roles (user_id,role_id) SELECT ${administratorId},id FROM roles WHERE key='administrator'`;
    await seedCapabilityUser(sql, cycleCounterId, "ipd_cycle_counter", [
      ["cycle_count", "create"], ["locations", "read"], ["inventory", "read"], ["items", "read"],
    ]);
  }, 120_000);

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
  });

  it("creates append-only source holds, command receipts and movement records with forced RLS", async () => {
    const rows = await sql`SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname IN (
        'inspection_case_pallet_holds','inbound_pallet_disposition_commands','inbound_pallet_disposition_movements')
      ORDER BY c.relname`;
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.relrowsecurity && row.relforcerowsecurity)).toBe(true);

    const columns = await sql`SELECT table_name,column_name FROM information_schema.columns
      WHERE table_schema='public' AND ((table_name='inspection_cases' AND column_name IN ('resolution_version','pallet_holds_finalized_at'))
        OR (table_name='inspection_dispositions' AND column_name IN ('command_id','outcome_line_key','source_hold_id')))`;
    expect(columns).toHaveLength(5);
  }, 30_000);

  it("keeps direct writes unavailable to authenticated users", async () => {
    const privileges = await sql`SELECT has_table_privilege('authenticated','public.inbound_pallet_disposition_commands','INSERT') AS can_insert,
      has_table_privilege('authenticated','public.inbound_pallet_disposition_movements','UPDATE') AS can_update,
      has_table_privilege('authenticated','public.inspection_case_pallet_holds','DELETE') AS can_delete,
      has_table_privilege('authenticated','public.inbound_pallet_disposition_content_staging','INSERT') AS can_stage`;
    expect(privileges[0]).toEqual({ can_insert: false, can_update: false, can_delete: false, can_stage: false });
  });

  async function location(kind: "inspection" | "storage"): Promise<string> {
    sequence += 1;
    const [row] = await sql`INSERT INTO locations
      (zone,rack,level,position,label,location_type,max_cbm_capacity,is_active,length_cm,width_cm,height_cm,max_weight_kg,max_pallet_count,stacking_allowed,max_stack_height_cm)
      VALUES (${kind},'R1','L1',${String(sequence)},${`IPD-${kind}-${sequence}`},${kind},10,true,200,200,200,1000,10,true,500) RETURNING id`;
    return row.id as string;
  }

  async function sourceCase(cartons = 2, contentCartons = cartons, sourceKind: "inspection" | "storage" = "inspection") {
    sequence += 1;
    const lotNumber = `IPD-LOT-${sequence}`;
    const [lot] = await sql`INSERT INTO lots (lot_number,wrr_item_id,item_id,flow_type,spq_snapshot,status)
      VALUES (${lotNumber},${fx.wrrItemMain},${fx.itemId},'vmi',10,'quarantined') RETURNING id`;
    const inspectionLocationId = await location(sourceKind);
    const seeded = await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL session_replication_role = replica");
      const [pallet] = await tx`INSERT INTO pallets
        (pallet_id,item_id,lot_id,lot_number,wrr_item_id,carton_count,status,location_id)
        VALUES (${`DSGC-PLT-IPD-${sequence}`},${fx.itemId},${lot.id as string},${lotNumber},${fx.wrrItemMain},${contentCartons},'active',${inspectionLocationId})
        RETURNING id`;
      await tx`UPDATE pallets SET length_cm=100,width_cm=100,height_cm=100,weight_kg=10 WHERE id=${pallet.id as string}`;
      const [content] = await tx`INSERT INTO pallet_contents
        (pallet_id,wrr_item_id,item_id,lot_id,carton_count,quantity,spq_snapshot,unit_cbm_snapshot,unit_weight_kg_snapshot)
        VALUES (${pallet.id as string},${fx.wrrItemMain},${fx.itemId},${lot.id as string},${contentCartons},${contentCartons * 10},10,0.5,1) RETURNING id`;
      return { palletId: pallet.id as string, contentId: content.id as string };
    });
    await sql`INSERT INTO lot_location_balances (lot_id,location_id,qty_received,qty_remaining,qty_committed)
      VALUES (${lot.id as string},${inspectionLocationId},${contentCartons * 10},${contentCartons * 10},0)`;
    const [caseRow] = await sql`INSERT INTO inspection_cases
      (context_type,source_ref_type,source_ref_id,lot_id,item_id,party_id,flow_type,opened_by,held_quantity,held_carton_count)
      VALUES ('inbound','wrr_item',${fx.wrrItemMain},${lot.id as string},${fx.itemId},${vendorId},'vmi',${STAFF_ID},${cartons * 10},${cartons}) RETURNING id`;
    const [hold] = await sql`INSERT INTO inspection_case_pallet_holds
      (inspection_case_id,pallet_id,pallet_content_id,inspection_location_id,source_allocation_id,lot_id,carton_count,quantity,spq_snapshot)
      VALUES (${caseRow.id as string},${seeded.palletId},${seeded.contentId},${inspectionLocationId},NULL,${lot.id as string},${cartons},${cartons * 10},10) RETURNING id`;
    await sql`UPDATE inspection_cases SET pallet_holds_finalized_at=now(),resolution_version=0 WHERE id=${caseRow.id as string}`;
    return { caseId: caseRow.id as string, holdId: hold.id as string, lotId: lot.id as string, lotNumber,
      palletId: seeded.palletId, contentId: seeded.contentId, inspectionLocationId, cartons };
  }

  async function callAs(db: Sql, userId: string, caseId: string, key: string, payload: Record<string, unknown>, expectedVersion = 0) {
    return db.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE authenticated");
      await tx`SELECT set_config('request.jwt.claims',${JSON.stringify({ sub: userId })},true)`;
      const [row] = await tx.unsafe(`SELECT rbac_internal.commit_inbound_pallet_disposition(
        $1::uuid,$2::uuid,$3::integer,$4::jsonb) AS result`, [caseId, key, expectedVersion, tx.json(payload as never)]);
      return row.result as Record<string, unknown>;
    });
  }

  it("conserves a two-carton hold split across two Storage locations, replays once, and rejects changed-key payload", async () => {
    const source = await sourceCase(2);
    await expect(sql`UPDATE lots SET status='available' WHERE id=${source.lotId}`)
      .rejects.toThrow(/non-turnover lot status may change only during its authorized inbound disposition/);
    const destA = await location("storage");
    const destB = await location("storage");
    const key = "00000000-0000-4000-8000-000000000501";
    const payload = { mode: "terminal", outcomes: [
      { outcomeLineKey: "split-a", sourceHoldId: source.holdId, type: "store", cartons: 1, quantity: 10,
        spqSnapshot: 10, destinationLocationId: destA },
      { outcomeLineKey: "split-b", sourceHoldId: source.holdId, type: "store", cartons: 1, quantity: 10,
        spqSnapshot: 10, destinationLocationId: destB },
    ] };

    await expect(callAs(sql, NOBODY_ID, source.caseId, key, payload)).rejects.toThrow();
    await expect(callAs(sql, resolverId, source.caseId, key, { mode: "terminal", outcomes: [
      { outcomeLineKey: "short", sourceHoldId: source.holdId, type: "store", cartons: 1, quantity: 10,
        spqSnapshot: 10, destinationLocationId: destA },
    ] })).rejects.toThrow(/conserve every source pallet hold/);
    const [unchanged] = await sql`SELECT qty_remaining FROM lot_location_balances WHERE lot_id=${source.lotId} AND location_id=${source.inspectionLocationId}`;
    expect(unchanged.qty_remaining).toBe(20);
    const [commandCount] = await sql`SELECT count(*)::int AS count FROM inbound_pallet_disposition_commands WHERE inspection_case_id=${source.caseId}`;
    expect(commandCount.count).toBe(0);

    const second = postgres(connectionString, { prepare: false, max: 1 });
    let firstResult: Record<string, unknown>;
    let concurrentResult: Record<string, unknown>;
    try {
      [firstResult, concurrentResult] = await Promise.all([
        callAs(sql, resolverId, source.caseId, key, payload),
        callAs(second, resolverId, source.caseId, key, payload),
      ]);
    } finally {
      await second.end({ timeout: 5 });
    }
    expect(firstResult).toMatchObject({ status: "passed", cartons: 2, quantity: 20, replayed: false });
    expect(concurrentResult).toMatchObject({ status: "passed", cartons: 2, quantity: 20, replayed: true });
    await expect(callAs(sql, resolverId, source.caseId, key, { ...payload, reason: "different payload" })).rejects.toThrow(/idempotency key was reused/);

    const balances = await sql`SELECT location_id,qty_received,qty_remaining FROM lot_location_balances
      WHERE lot_id=${source.lotId} ORDER BY location_id`;
    expect(balances).toContainEqual({ location_id: source.inspectionLocationId, qty_received: 20, qty_remaining: 0 });
    expect(balances).toContainEqual({ location_id: destA, qty_received: 10, qty_remaining: 10 });
    expect(balances).toContainEqual({ location_id: destB, qty_received: 10, qty_remaining: 10 });
    const [resolvedLot] = await sql`SELECT status FROM lots WHERE id=${source.lotId}`;
    expect(resolvedLot.status).toBe("available");
    const movements = await sql`SELECT carton_count,quantity,destination_location_id,destination_pallet_id
      FROM inbound_pallet_disposition_movements WHERE inspection_case_id=${source.caseId} ORDER BY outcome_line_key`;
    expect(movements).toHaveLength(2);
    expect(movements.reduce((sum, row) => sum + Number(row.carton_count), 0)).toBe(2);
    expect(movements.reduce((sum, row) => sum + Number(row.quantity), 0)).toBe(20);
    expect(new Set(movements.map((row) => row.destination_pallet_id)).size).toBe(2);
    const childContents = await sql`SELECT pc.carton_count,pc.quantity,p.parent_pallet_id
      FROM pallet_contents pc JOIN pallets p ON p.id=pc.pallet_id
      WHERE p.parent_pallet_id=${source.palletId} ORDER BY pc.id`;
    expect(childContents).toHaveLength(2);
    expect(childContents.every((row) => row.carton_count === 1 && row.quantity === 10 && row.parent_pallet_id === source.palletId)).toBe(true);

    const unrelatedSource = await sourceCase(1);
    const unrelatedDestination = await location("storage");
    const unrelatedChild = await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL session_replication_role = replica");
      const [child] = await tx`INSERT INTO pallets
        (pallet_id,item_id,lot_id,lot_number,wrr_item_id,carton_count,status,parent_pallet_id,location_id,length_cm,width_cm,height_cm,weight_kg)
        VALUES (${`DSGC-PLT-IPD-UNRELATED-${sequence}`},${fx.itemId},${unrelatedSource.lotId},${unrelatedSource.lotNumber},
          ${fx.wrrItemMain},1,'active',${unrelatedSource.palletId},${unrelatedDestination},100,100,100,10) RETURNING id`;
      return child.id as string;
    });
    await expect(sql`INSERT INTO pallet_contents
      (pallet_id,wrr_item_id,item_id,lot_id,carton_count,quantity,spq_snapshot,unit_cbm_snapshot,unit_weight_kg_snapshot)
      VALUES (${unrelatedChild},${fx.wrrItemMain},${fx.itemId},${unrelatedSource.lotId},1,10,10,0.5,1)`)
      .rejects.toThrow(/exact inbound disposition outcome/);
    const unrelatedContent = await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL session_replication_role = replica");
      const [content] = await tx`INSERT INTO pallet_contents
        (pallet_id,wrr_item_id,item_id,lot_id,carton_count,quantity,spq_snapshot,unit_cbm_snapshot,unit_weight_kg_snapshot)
        VALUES (${unrelatedChild},${fx.wrrItemMain},${fx.itemId},${unrelatedSource.lotId},1,10,10,0.5,1) RETURNING id`;
      return content.id as string;
    });
    await expect(sql`INSERT INTO pallet_location_allocations
      (pallet_uuid,pallet_content_id,wrr_item_id,item_id,item_code,lot_id,lot_number,location_id,carton_count,quantity,spq_snapshot,unit_cbm,unit_weight_kg,committed_by_user_id)
      VALUES (${unrelatedChild},${unrelatedContent},${fx.wrrItemMain},${fx.itemId},'ITEM-PF1',${unrelatedSource.lotId},
        ${unrelatedSource.lotNumber},${unrelatedDestination},1,10,10,0.5,1,${resolverId})`)
      .rejects.toThrow(/exact inbound disposition outcome/);
  }, 30_000);

  it("keeps held quantity quarantined without moving stock", async () => {
    const source = await sourceCase(1);
    const result = await callAs(sql, resolverId, source.caseId, "00000000-0000-4000-8000-000000000502", {
      mode: "hold", holdReason: "Awaiting supplier review", outcomes: [],
    });
    expect(result).toMatchObject({ status: "open", replayed: false });
    const [caseRow] = await sql`SELECT status FROM inspection_cases WHERE id=${source.caseId}`;
    const [lot] = await sql`SELECT status FROM lots WHERE id=${source.lotId}`;
    const [balance] = await sql`SELECT qty_remaining FROM lot_location_balances WHERE lot_id=${source.lotId}`;
    expect(caseRow.status).toBe("open");
    expect(lot.status).toBe("quarantined");
    expect(balance.qty_remaining).toBe(10);
    expect(await sql`SELECT count(*)::int AS count FROM inbound_pallet_disposition_movements WHERE inspection_case_id=${source.caseId}`).toEqual([{ count: 0 }]);
  });

  it("returns the held Pallet ID to its supplier with an attested physical outcome", async () => {
    const source = await sourceCase(1);
    const directUpdateRows = await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE authenticated");
      await tx`SELECT set_config('request.jwt.claims',${JSON.stringify({ sub: resolverId })},true)`;
      return tx`UPDATE pallets SET status='released',location_id=NULL WHERE id=${source.palletId} RETURNING id`;
    });
    expect(directUpdateRows).toHaveLength(0);
    const result = await callAs(sql, resolverId, source.caseId, "00000000-0000-4000-8000-000000000503", {
      mode: "terminal", outcomes: [{ outcomeLineKey: "return-one", sourceHoldId: source.holdId,
        type: "return_to_party", cartons: 1, quantity: 10, spqSnapshot: 10,
        recipientPartyId: vendorId, physicalAttested: true, reason: "Supplier accepted return" }],
    });
    expect(result).toMatchObject({ status: "failed", cartons: 1, quantity: 10 });
    const [movement] = await sql`SELECT outcome_type,recipient_party_id,physical_attested_by_user_id,quantity
      FROM inbound_pallet_disposition_movements WHERE inspection_case_id=${source.caseId}`;
    const [pallet] = await sql`SELECT status FROM pallets WHERE id=${source.palletId}`;
    const [lot] = await sql`SELECT status FROM lots WHERE id=${source.lotId}`;
    expect(movement).toMatchObject({ outcome_type: "return_to_party", recipient_party_id: vendorId,
      physical_attested_by_user_id: resolverId, quantity: 10 });
    expect(pallet.status).toBe("released");
    expect(lot.status).toBe("depleted");
  });

  it("writes off only with Administrator confirmation and physical removal evidence", async () => {
    const source = await sourceCase(1);
    const result = await callAs(sql, administratorId, source.caseId, "00000000-0000-4000-8000-000000000504", {
      mode: "terminal", outcomes: [{ outcomeLineKey: "writeoff-one", sourceHoldId: source.holdId,
        type: "write_off", cartons: 1, quantity: 10, spqSnapshot: 10,
        physicalAttested: true, administratorConfirmed: true, reason: "Damaged beyond recovery" }],
    });
    expect(result).toMatchObject({ status: "failed", cartons: 1, quantity: 10 });
    const [movement] = await sql`SELECT outcome_type,physical_attested_by_user_id,write_off_confirmed_by_user_id,quantity
      FROM inbound_pallet_disposition_movements WHERE inspection_case_id=${source.caseId}`;
    const [pallet] = await sql`SELECT status FROM pallets WHERE id=${source.palletId}`;
    expect(movement).toMatchObject({ outcome_type: "write_off", physical_attested_by_user_id: administratorId,
      write_off_confirmed_by_user_id: administratorId, quantity: 10 });
    expect(pallet.status).toBe("consumed");
  });

  it("rolls back a stale case and a destination-capacity failure", async () => {
    const stale = await sourceCase(1);
    const staleDest = await location("storage");
    const stalePayload = { mode: "terminal", outcomes: [{ outcomeLineKey: "stale", sourceHoldId: stale.holdId,
      type: "store", cartons: 1, quantity: 10, spqSnapshot: 10, destinationLocationId: staleDest }] };
    await expect(callAs(sql, resolverId, stale.caseId, "00000000-0000-4000-8000-000000000505", stalePayload, 1)).rejects.toThrow(/stale/);

    const constrained = await sourceCase(1);
    const tooSmall = await location("storage");
    await sql`UPDATE locations SET max_cbm_capacity=0.1 WHERE id=${tooSmall}`;
    const payload = { mode: "terminal", outcomes: [{ outcomeLineKey: "too-large", sourceHoldId: constrained.holdId,
      type: "store", cartons: 1, quantity: 10, spqSnapshot: 10, destinationLocationId: tooSmall }] };
    await expect(callAs(sql, resolverId, constrained.caseId, "00000000-0000-4000-8000-000000000506", payload))
      .rejects.toThrow(/capacity exceeded/);
    const [caseRow] = await sql`SELECT status FROM inspection_cases WHERE id=${constrained.caseId}`;
    const [balance] = await sql`SELECT qty_remaining FROM lot_location_balances WHERE lot_id=${constrained.lotId}`;
    const [commands] = await sql`SELECT count(*)::int AS count FROM inbound_pallet_disposition_commands WHERE inspection_case_id=${constrained.caseId}`;
    expect(caseRow.status).toBe("open");
    expect(balance.qty_remaining).toBe(10);
    expect(commands.count).toBe(0);
  });

  it("creates a post-disposition cycle-count snapshot from movement-adjusted cartons", async () => {
    const source = await sourceCase(1, 2, "storage");
    const sourceAllocation = await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL session_replication_role = replica");
      const [allocation] = await tx`INSERT INTO pallet_location_allocations
        (pallet_uuid,pallet_content_id,wrr_item_id,item_id,item_code,lot_id,lot_number,location_id,carton_count,quantity,spq_snapshot,unit_cbm,unit_weight_kg,committed_by_user_id)
        SELECT p.id,pc.id,pc.wrr_item_id,pc.item_id,i.code,pc.lot_id,l.lot_number,${source.inspectionLocationId},2,20,10,0.5,1,${STAFF_ID}
        FROM pallets p JOIN pallet_contents pc ON pc.pallet_id=p.id JOIN items i ON i.id=pc.item_id JOIN lots l ON l.id=pc.lot_id
        WHERE p.id=${source.palletId} RETURNING id`;
      return allocation.id as string;
    });
    const destination = await location("storage");
    const result = await callAs(sql, resolverId, source.caseId, "00000000-0000-4000-8000-000000000507", {
      mode: "terminal", outcomes: [{ outcomeLineKey: "move-one", sourceHoldId: source.holdId,
        type: "store", cartons: 1, quantity: 10, spqSnapshot: 10, destinationLocationId: destination }],
    });
    expect(result).toMatchObject({ status: "passed", cartons: 1, quantity: 10 });
    const [snapshotInputs] = await sql`SELECT pla.carton_count AS allocated,
        coalesce((SELECT sum(m.cartons_removed) FROM pallet_allocation_movements m
          WHERE m.pallet_content_id=pla.pallet_content_id AND m.location_id=pla.location_id),0)::int AS picked,
        coalesce((SELECT sum(m.carton_count) FROM inbound_pallet_disposition_movements m
          WHERE m.source_pallet_content_id=pla.pallet_content_id AND m.source_location_id=pla.location_id),0)::int AS dispositioned
      FROM pallet_location_allocations pla WHERE pla.id=${sourceAllocation}`;
    expect(snapshotInputs).toEqual({ allocated: 2, picked: 0, dispositioned: 1 });
    const [exactSnapshot] = await sql`SELECT count(*)::int AS matching_rows,
        min(pla.carton_count-coalesce(m.removed,0)-coalesce(ipd.removed,0)+coalesce(c.adjusted,0))::int AS computed_cartons,
        min((pla.carton_count-coalesce(m.removed,0)-coalesce(ipd.removed,0)+coalesce(c.adjusted,0))*pla.spq_snapshot)::int AS computed_qty
      FROM public.pallet_location_allocations pla
      LEFT JOIN (SELECT pallet_content_id,location_id,sum(cartons_removed)::int removed FROM public.pallet_allocation_movements GROUP BY pallet_content_id,location_id) m
        ON m.pallet_content_id=pla.pallet_content_id AND m.location_id=pla.location_id
      LEFT JOIN (SELECT pallet_location_allocation_id,sum(cartons_delta)::int adjusted FROM public.pallet_count_adjustments GROUP BY pallet_location_allocation_id) c
        ON c.pallet_location_allocation_id=pla.id
      LEFT JOIN (SELECT source_pallet_content_id,source_location_id,sum(carton_count)::int removed FROM public.inbound_pallet_disposition_movements GROUP BY source_pallet_content_id,source_location_id) ipd
        ON ipd.source_pallet_content_id=pla.pallet_content_id AND ipd.source_location_id=pla.location_id
      WHERE pla.id=${sourceAllocation} AND pla.pallet_uuid=${source.palletId}
        AND pla.pallet_content_id=${source.contentId}
        AND pla.lot_id=${source.lotId} AND pla.location_id=${source.inspectionLocationId} AND pla.spq_snapshot=10`;
    expect(exactSnapshot).toEqual({ matching_rows: 1, computed_cartons: 1, computed_qty: 10 });
    const [{ createCycleCount }, { rlsPool }] = await Promise.all([
      import("@/lib/actions/cycle-count"),
      import("@/lib/db/rls-pool"),
    ]);
    const cycleCountResult = await createCycleCount({
      getContext: async () => ({ kind: "authorized", context: {
        userId: STAFF_ID, profileStatus: "active", activeRoleKeys: ["warehouse_staff"],
        grants: [
          { resource: "cycle_count", action: "create", scopeKind: "global" },
          { resource: "locations", action: "read", scopeKind: "global" },
          { resource: "inventory", action: "read", scopeKind: "global" },
          { resource: "items", action: "read", scopeKind: "global" },
        ], partyScopes: [],
      } }),
    }, source.inspectionLocationId, "ipd-count-1", {
      getAuthenticatedSession: async () => ({ userId: STAFF_ID }), pool: rlsPool,
    });
    expect(cycleCountResult, JSON.stringify(cycleCountResult)).toMatchObject({ ok: true });
    if (!cycleCountResult.ok || !cycleCountResult.sessionId) throw new Error("createCycleCount did not return a session");
    const sessionId = String(cycleCountResult.sessionId);
    const duplicateCount = await createCycleCount({
      getContext: async () => ({ kind: "authorized", context: {
        userId: STAFF_ID, profileStatus: "active", activeRoleKeys: ["warehouse_staff"],
        grants: [
          { resource: "cycle_count", action: "create", scopeKind: "global" },
          { resource: "locations", action: "read", scopeKind: "global" },
          { resource: "inventory", action: "read", scopeKind: "global" },
          { resource: "items", action: "read", scopeKind: "global" },
        ], partyScopes: [],
      } }),
    }, source.inspectionLocationId, "ipd-count-2", {
      getAuthenticatedSession: async () => ({ userId: STAFF_ID }), pool: rlsPool,
    });
    expect(duplicateCount).toMatchObject({ ok: false, reason: "active_count_exists", sessionId });
    const [line] = await sql`SELECT system_qty,system_cartons,line_kind,pallet_location_allocation_id,pallet_content_id,source_pallet_id
      FROM cycle_count_lines WHERE session_id=${sessionId}`;
    expect(line).toMatchObject({ system_qty: 10, system_cartons: 1, line_kind: "pallet",
      pallet_location_allocation_id: sourceAllocation, pallet_content_id: source.contentId, source_pallet_id: source.palletId });
  }, 30_000);
});
