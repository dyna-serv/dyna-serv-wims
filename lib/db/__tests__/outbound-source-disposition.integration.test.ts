// Runtime PostgreSQL tests for the candidate outbound source-pallet resolver.
// Requires TEST_DATABASE_URL to name a disposable PostgreSQL database.
import { readFileSync } from "node:fs";
import path from "node:path";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyMigrations,
  connect,
  connectionString,
  hasLiveDb,
  insertPallet,
  replayMigrations,
  resetDatabase,
  seedCapabilityUser,
  seedPalletFixtures,
  type PalletFixtures,
} from "./helpers/real-postgres";

const U = (n: number) => `cccccccc-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OPENER = U(1);
const RECOUNTER = U(2);
const APPROVER = U(3);
const VERIFIER = U(4);
const NO_ACCESS = U(5);
const REQUEST = "dddddddd-0000-4000-8000-000000000001";

const candidates = [
  "20261221163000_outbound_source_discrepancies.sql",
  "20261221170000_item_withdrawal_pack_policies.sql",
  "20261221180000_outbound_source_carton_reconciliation.sql",
  "20261222110000_outbound_staged_contents.sql",
];

describe.skipIf(!hasLiveDb)("outbound source disposition (real PostgreSQL)", () => {
  let sql: Sql;
  let fx: PalletFixtures;
  let pickListId = "";
  let allocationId = "";
  let discrepancyId = "";
  let approvalId = "";
  let inspectionLocationId = "";
  let sourcePalletId = "";
  let sourceContentId = "";

  async function asUserCommit<T>(db: Sql, userId: string, work: (tx: Sql) => Promise<T>): Promise<T> {
    return db.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE authenticated");
      await tx`SELECT set_config('request.jwt.claims', ${JSON.stringify({ sub: userId })}, true)`;
      return work(tx as unknown as Sql);
    }) as Promise<T>;
  }

  async function seedDisposition() {
    const [party] = await sql`INSERT INTO parties (code, name) VALUES ('OUT-DISP', 'Outbound disposition test') RETURNING id`;
    await sql`INSERT INTO permissions (resource,action,description,is_active) VALUES
      ('dispatch','execute','Outbound dispatch execution test capability',true),
      ('pick_list','execute','Pallet pick execution test capability',true),
      ('inspection','resolve','Inspection disposition test capability',true)
      ON CONFLICT (resource,action) DO NOTHING`;
    await seedCapabilityUser(sql, OPENER, "out_disp_opener", [["dispatch", "execute"], ["pick_list", "execute"]]);
    await seedCapabilityUser(sql, RECOUNTER, "out_disp_recounter", [["dispatch", "execute"], ["pick_list", "execute"]]);
    await seedCapabilityUser(sql, APPROVER, "out_disp_approver", [["dispatch", "execute"], ["inspection", "resolve"], ["pick_list", "execute"], ["pick_recovery", "approve"]]);
    await seedCapabilityUser(sql, VERIFIER, "out_disp_verifier", [["dispatch", "execute"], ["pick_recovery", "approve"]]);
    await seedCapabilityUser(sql, NO_ACCESS, "out_disp_no_access", []);
    await sql`INSERT INTO wims_security.credential_clock (user_id,changed_at)
      VALUES (${OPENER},now()),(${RECOUNTER},now()),(${APPROVER},now()),(${VERIFIER},now()),(${NO_ACCESS},now())
      ON CONFLICT (user_id) DO UPDATE SET changed_at=EXCLUDED.changed_at`;
    fx = await seedPalletFixtures(sql, String(party.id));
    const [customer] = await sql`SELECT default_supplier_party_id AS id FROM items WHERE id = ${fx.itemId}`;
    const customerId = String(customer.id);
    const [storage] = await sql`INSERT INTO locations
      (zone,rack,level,position,label,location_type,max_cbm_capacity,length_cm,width_cm,height_cm,max_weight_kg,is_active)
      VALUES ('storage','D','1','01','OUT-DISP-01','storage',100,500,500,500,10000,true) RETURNING id`;
    const [inspection] = await sql`INSERT INTO locations (zone,rack,level,position,label,location_type,max_cbm_capacity,is_active)
      VALUES ('hold','OUT','0','01','OUT-DISP-INSPECT','inspection',100,true) RETURNING id`;
    inspectionLocationId = String(inspection.id);

    const sourceSetup = await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL session_replication_role = replica");
      const source = await insertPallet(fx, { location_id: String(storage.id), carton_count: 10, wrr_item_id: fx.wrrItemMain }, tx as unknown as Sql);
      await tx`UPDATE pallets SET length_cm=100,width_cm=100,height_cm=100,weight_kg=100 WHERE id=${String(source[0].id)}`;
      const [content] = await tx`INSERT INTO pallet_contents (pallet_id,wrr_item_id,item_id,lot_id,carton_count,quantity,spq_snapshot,remaining_carton_count,remaining_quantity)
        VALUES (${String(source[0].id)},${fx.wrrItemMain},${fx.itemId},${fx.lotA},10,100,10,10,100) RETURNING id`;
      const [wrr] = await tx`SELECT wrr_id FROM wrr_items WHERE id=${fx.wrrItemMain}`;
      const [draft] = await tx`INSERT INTO receiving_pallet_drafts
        (wrr_id,pallet_id,status,client_request_id,created_by,committed_pallet_uuid,committed_at)
        VALUES (${String(wrr.wrr_id)},'OUT-DISP-RECEIVED','committed',${U(106)},${OPENER},${String(source[0].id)},now()) RETURNING id`;
      const [draftContent] = await tx`INSERT INTO receiving_pallet_draft_contents
        (draft_id,wrr_item_id,item_id,lot_number,carton_count,quantity,spq_snapshot)
        VALUES (${String(draft.id)},${fx.wrrItemMain},${fx.itemId},'LOT-A',10,100,10) RETURNING id`;
      const [draftAllocation] = await tx`INSERT INTO receiving_pallet_draft_allocations
        (draft_id,draft_content_id,wrr_item_id,item_id,item_code,lot_number,location_id,carton_count,quantity,spq_snapshot,unit_cbm,created_by_user_id)
        VALUES (${String(draft.id)},${String(draftContent.id)},${fx.wrrItemMain},${fx.itemId},'ITEM-PF1','LOT-A',${String(storage.id)},10,100,10,0.5,${OPENER}) RETURNING id`;
      await tx`INSERT INTO pallet_location_allocations
        (draft_id,draft_allocation_id,pallet_uuid,pallet_content_id,wrr_item_id,item_id,item_code,lot_id,lot_number,location_id,carton_count,quantity,spq_snapshot,unit_cbm,committed_by_user_id)
        VALUES (${String(draft.id)},${String(draftAllocation.id)},${String(source[0].id)},${String(content.id)},${fx.wrrItemMain},${fx.itemId},'ITEM-PF1',${fx.lotA},'LOT-A',${String(storage.id)},10,100,10,0.5,${OPENER})`;
      return { source: source[0], content };
    });
    sourcePalletId = String(sourceSetup.source.id);
    const content = sourceSetup.content;
    sourceContentId = String(content.id);
    const [balance] = await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL session_replication_role = replica");
      return tx`INSERT INTO lot_location_balances (lot_id,location_id,qty_received,qty_remaining,qty_committed)
        VALUES (${fx.lotA},${String(storage.id)},100,100,100) RETURNING id`;
    });
    const [list] = await sql`INSERT INTO pick_lists
      (pick_list_number,customer_party_id,end_customer_party_id,flow_type,status)
      VALUES ('PL-OUT-DISP',${customerId},${customerId},'vmi','picked') RETURNING id`;
    pickListId = String(list.id);
    const [line] = await sql`INSERT INTO pick_list_items
      (pick_list_id,item_id,item_code,customer_item_code,item_description,lot_id,lot_number,location_id,location_label,qty,spq,number_of_boxes,pack_policy_snapshot)
      VALUES (${pickListId},${fx.itemId},'ITEM-PF1','CUST-PF1','Pallet item 1',${fx.lotA},'LOT-A',${String(storage.id)},'OUT-DISP-01',100,10,10,'required') RETURNING id`;
    const [commitment] = await sql`INSERT INTO inventory_commitments (commitment_number,pick_list_id,status,created_by_user_id)
      VALUES ('COM-OUT-DISP',${pickListId},'active',${OPENER}) RETURNING id`;
    await sql`INSERT INTO inventory_commitment_lines (commitment_id,pick_list_item_id,lot_location_balance_id,qty_committed,status)
      VALUES (${String(commitment.id)},${String(line.id)},${String(balance.id)},100,'active')`;
    const [allocation] = await sql`INSERT INTO pallet_pick_allocations
      (pick_list_item_id,source_pallet_id,pallet_content_id,source_location_id,item_id,lot_id,item_code_snapshot,lot_number_snapshot,source_pallet_id_snapshot,location_label_snapshot,spq_snapshot,cartons_reserved,quantity_reserved,cartons_picked,quantity_picked,status,reserved_by_user_id)
      VALUES (${String(line.id)},${sourcePalletId},${sourceContentId},${String(storage.id)},${fx.itemId},${fx.lotA},'ITEM-PF1','LOT-A',${String(sourceSetup.source.pallet_id)},'OUT-DISP-01',10,10,100,2,20,'short',${OPENER}) RETURNING id`;
    allocationId = String(allocation.id);

    await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL session_replication_role = replica");
      await tx`UPDATE pallet_contents SET remaining_carton_count=8,remaining_quantity=80 WHERE id=${sourceContentId}`;
    });

    const initialManifest = await sql.begin(async (tx) => {
      const [outbound] = await tx`INSERT INTO pallets (pallet_id,item_id,lot_number,lot_id,wrr_item_id,carton_count,status,location_id,handling_unit_type)
        VALUES ('OUT-DISP-OUTBOUND',NULL,NULL,NULL,NULL,2,'active',NULL,'pallet') RETURNING id`;
      const [manifest] = await tx`INSERT INTO outbound_pallet_manifests (client_request_id,pick_list_id,pallet_id,status,created_by_user_id,frozen_by_user_id,frozen_at)
        VALUES (${U(101)},${pickListId},${String(outbound.id)},'draft',${OPENER},NULL,NULL) RETURNING id`;
      const [manifestLine] = await tx`INSERT INTO outbound_pallet_manifest_lines
        (manifest_id,pick_list_item_id,item_id,lot_id,item_code_snapshot,lot_number_snapshot,cartons_expected,quantity_expected,spq_snapshot)
        VALUES (${String(manifest.id)},${String(line.id)},${fx.itemId},${fx.lotA},'ITEM-PF1','LOT-A',2,20,10) RETURNING id`;
      const [manifestSource] = await tx`INSERT INTO outbound_pallet_manifest_sources (manifest_line_id,pallet_pick_allocation_id,cartons,quantity)
        VALUES (${String(manifestLine.id)},${allocationId},2,20) RETURNING id`;
      await tx`INSERT INTO outbound_pallet_staging_contents
        (manifest_id,manifest_line_id,manifest_source_id,allocation_id,outbound_pallet_id,source_pallet_id,source_content_id,source_location_id,item_id,lot_id,spq_snapshot,cartons_staged,quantity_staged,created_by_user_id)
        VALUES (${String(manifest.id)},${String(manifestLine.id)},${String(manifestSource.id)},${allocationId},${String(outbound.id)},${sourcePalletId},${sourceContentId},${String(storage.id)},${fx.itemId},${fx.lotA},10,2,20,${OPENER})`;
      await tx`UPDATE outbound_pallet_manifests SET status='frozen',frozen_by_user_id=${OPENER},frozen_at=now() WHERE id=${String(manifest.id)}`;
      return { outboundId: String(outbound.id), manifestId: String(manifest.id), lineId: String(manifestLine.id), sourceId: String(manifestSource.id) };
    });
    const discrepancy = await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL session_replication_role = replica");
      const [row] = await tx`INSERT INTO outbound_pallet_discrepancies
        (operation_request_id,manifest_line_id,manifest_source_id,allocation_id,source_pallet_id,pallet_content_id,source_location_id,source_content_updated_at,source_allocation_updated_at,spq_snapshot,expected_cartons,expected_quantity,condition,status,opened_by_user_id,recount_by_user_id,recounted_at,recount_reason,approved_by_user_id,approved_at,approval_request_id,decision_reason,version,good_cartons,picked_cartons,damaged_cartons,missing_cartons,observed_cartons,observed_quantity)
        VALUES (${U(102)},${initialManifest.lineId},${initialManifest.sourceId},${allocationId},${sourcePalletId},${sourceContentId},${String(storage.id)},
          (SELECT updated_at FROM pallet_contents WHERE id=${sourceContentId}),
          (SELECT updated_at FROM pallet_pick_allocations WHERE id=${allocationId}),
          10,10,100,'damaged','approved',${OPENER},${RECOUNTER},now(),'counted exact source',${APPROVER},now(),${U(103)},'approved exact recount',3,7,2,1,2,7,70) RETURNING id`;
      const id = String(row.id);
      const snapshot = { discrepancy_id: id, good_cartons: 7, picked_cartons: 2, damaged_cartons: 1, missing_cartons: 2 };
      await tx`INSERT INTO approval_requests (id,idempotency_key,approval_type,requested_action,target_resource_type,target_resource_id,target_snapshot,requester_user_id,reason,status,expiry_at,source_command,source_reference)
        VALUES (${U(103)},'OUT-DISP-APPROVAL','outbound_source_discrepancy','resolve_outbound_source_discrepancy','outbound_pallet_discrepancies',${id},${JSON.stringify(snapshot)}::jsonb,${RECOUNTER},'approved recount','approved',now()+interval '1 day','test','fixture')`;
      await tx`INSERT INTO approval_decisions (request_id,reviewer_user_id,outcome,reason)
        VALUES (${U(103)},${APPROVER},'approved','independent approval')`;
      return id;
    });
    discrepancyId = discrepancy;
    return;
  }

  beforeAll(async () => {
    sql = connect();
    if (process.env.WIMS_OUTBOUND_CANDIDATE_SCHEMA_READY !== "1") {
      await resetDatabase(sql);
      await applyMigrations(sql, replayMigrations());
      for (const candidate of candidates) {
        const source = readFileSync(path.resolve(process.cwd(), "supabase/migration-candidates", candidate), "utf8");
        await sql.unsafe(source);
      }
    }
  }, 180_000);

  afterAll(async () => { await sql?.end({ timeout: 5 }); });

  it("enforces RLS, rolls back failures, reconciles exact source counts, and closes only after independent replacement verification", async () => {
    await seedDisposition();
    const call = (db: Sql, userId: string) => asUserCommit(db, userId, (tx) => tx`SELECT public.apply_outbound_source_physical_disposition(
      ${discrepancyId}::uuid,${U(103)}::uuid,3,${REQUEST}::uuid,${inspectionLocationId}::uuid,'damage and missing source recount') AS result`);

    await sql.unsafe(`CREATE FUNCTION public.outbound_test_fail_after_content() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced resolver rollback'; END $$`);
    await sql.unsafe(`CREATE TRIGGER outbound_test_fail_after_content AFTER UPDATE OF remaining_carton_count ON public.pallet_contents FOR EACH ROW EXECUTE FUNCTION public.outbound_test_fail_after_content()`);
    await expect(call(sql, APPROVER)).rejects.toThrow(/forced resolver rollback/);
    await sql.unsafe("DROP TRIGGER outbound_test_fail_after_content ON public.pallet_contents");
    await sql.unsafe("DROP FUNCTION public.outbound_test_fail_after_content()");
    const [rolledBack] = await sql`SELECT
      (SELECT count(*) FROM outbound_source_pallet_recount_movements WHERE discrepancy_id=${discrepancyId})::int AS recounts,
      (SELECT remaining_carton_count FROM pallet_contents WHERE id=${sourceContentId}) AS source_cartons,
      (SELECT qty_remaining FROM lot_location_balances WHERE lot_id=${fx.lotA} AND location_id=(SELECT source_location_id FROM outbound_pallet_discrepancies WHERE id=${discrepancyId})) AS balance`;
    expect(rolledBack).toMatchObject({ recounts: 0, source_cartons: 8, balance: 100 });

    await expect(call(sql, NO_ACCESS)).rejects.toThrow(/dispatch\.execute, inspection\.resolve and pick_list\.execute are required/);
    const one = postgres(connectionString, { prepare: false, max: 1 });
    const two = postgres(connectionString, { prepare: false, max: 1 });
    const [first, second] = await Promise.all([call(one as unknown as Sql, APPROVER), call(two as unknown as Sql, APPROVER)]);
    await Promise.all([one.end(), two.end()]);
    expect(String(first[0].result)).toBe(String(second[0].result));
    const retry = await call(sql, APPROVER);
    expect(String(retry[0].result)).toBe(String(first[0].result));
    const [movementCounts] = await sql`SELECT
      (SELECT count(*) FROM outbound_source_pallet_recount_movements WHERE discrepancy_id=${discrepancyId})::int AS recounts,
      (SELECT count(*) FROM outbound_staged_content_movements WHERE discrepancy_id=${discrepancyId})::int AS movements`;
    expect(movementCounts).toMatchObject({ recounts: 1, movements: 0 });
    const [source] = await sql`SELECT remaining_carton_count,remaining_quantity FROM pallet_contents WHERE id=${sourceContentId}`;
    expect(source).toMatchObject({ remaining_carton_count: 5, remaining_quantity: 50 });
    const [allocation] = await sql`SELECT cartons_picked,cartons_released,cartons_damaged,status FROM pallet_pick_allocations WHERE id=${allocationId}`;
    expect(allocation).toMatchObject({ cartons_picked: 2, cartons_released: 3, cartons_damaged: 1, status: "short" });
    const [balances] = await sql`SELECT
      (SELECT qty_remaining FROM lot_location_balances WHERE lot_id=${fx.lotA} AND location_id=(SELECT source_location_id FROM outbound_pallet_discrepancies WHERE id=${discrepancyId})) AS source_remaining,
      (SELECT qty_remaining FROM lot_location_balances WHERE lot_id=${fx.lotA} AND location_id=${inspectionLocationId}) AS inspection_remaining`;
    expect(Number(balances.source_remaining)).toBe(70);
    expect(Number(balances.inspection_remaining)).toBe(10);

    const [originalLine] = await sql`SELECT pick_list_item_id FROM outbound_pallet_manifest_lines WHERE id=(SELECT manifest_line_id FROM outbound_pallet_discrepancies WHERE id=${discrepancyId})`;
    await sql`UPDATE pallet_pick_allocations SET cartons_reserved=7,quantity_reserved=70,cartons_picked=7,quantity_picked=70,
      cartons_released=0,quantity_released=0,cartons_damaged=0,quantity_damaged=0,inspection_case_id=NULL,damaged_child_pallet_id=NULL,
      status='picked',recovery_approval_request_id=${U(104)} WHERE id=${allocationId}`;
    const alternateSetup = await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL session_replication_role = replica");
      const alternatePallet = await insertPallet(fx, { pallet_id: "OUT-DISP-ALT", item_id: fx.itemId, lot_id: fx.lotB, wrr_item_id: fx.wrrItemMain, lot_number: "LOT-B", carton_count: 3, location_id: null }, tx as unknown as Sql);
      const [alternateContent] = await tx`INSERT INTO pallet_contents (pallet_id,wrr_item_id,item_id,lot_id,carton_count,quantity,spq_snapshot,remaining_carton_count,remaining_quantity)
        VALUES (${String(alternatePallet[0].id)},${fx.wrrItemMain},${fx.itemId},${fx.lotB},3,30,10,3,30) RETURNING id`;
      return { alternatePallet: alternatePallet[0], alternateContent };
    });
    const alternatePallet = alternateSetup.alternatePallet;
    const alternateContent = alternateSetup.alternateContent;
    const [alternateLine] = await sql`INSERT INTO pick_list_items
      (pick_list_id,item_id,item_code,customer_item_code,item_description,lot_id,lot_number,location_id,location_label,qty,spq,number_of_boxes,pack_policy_snapshot)
      VALUES (${pickListId},${fx.itemId},'ITEM-PF1','CUST-PF1','Pallet item 1',${fx.lotB},'LOT-B',${inspectionLocationId},'OUT-DISP-ALT-LOC',30,10,3,'required') RETURNING id`;
    const [alternateAllocation] = await sql`INSERT INTO pallet_pick_allocations
      (pick_list_item_id,source_pallet_id,pallet_content_id,source_location_id,item_id,lot_id,item_code_snapshot,lot_number_snapshot,source_pallet_id_snapshot,location_label_snapshot,spq_snapshot,cartons_reserved,quantity_reserved,cartons_picked,quantity_picked,status,recovery_approval_request_id,reserved_by_user_id)
      VALUES (${String(alternateLine.id)},${String(alternatePallet.id)},${String(alternateContent.id)},${inspectionLocationId},${fx.itemId},${fx.lotB},'ITEM-PF1','LOT-B','OUT-DISP-ALT','OUT-DISP-ALT-LOC',10,3,30,3,30,'picked',${U(104)},${OPENER}) RETURNING id`;
    const altSnapshot = { original_allocation_id: allocationId };
    await sql`INSERT INTO approval_requests (id,idempotency_key,approval_type,requested_action,target_resource_type,target_resource_id,target_snapshot,requester_user_id,reason,status,expiry_at)
      VALUES (${U(104)},'OUT-DISP-ALT-APPROVAL','fifo_override','short_pick_alternate','pallet_pick_allocations',${allocationId},${JSON.stringify(altSnapshot)}::jsonb,${OPENER},'approved alternate','approved',now()+interval '1 day')`;

    const [sourceLocation] = await sql`SELECT source_location_id AS id FROM outbound_pallet_discrepancies WHERE id=${discrepancyId}`;
    const replacementLines = [
      { line: String(originalLine.pick_list_item_id), item: fx.itemId, lot: fx.lotA, lotNumber: "LOT-A", allocation: allocationId, content: sourceContentId, sourcePallet: sourcePalletId, location: String(sourceLocation.id), cartons: 7 },
      { line: String(alternateLine.id), item: fx.itemId, lot: fx.lotB, lotNumber: "LOT-B", allocation: String(alternateAllocation.id), content: String(alternateContent.id), sourcePallet: String(alternatePallet.id), location: inspectionLocationId, cartons: 3 },
    ];
    const replacementId = await sql.begin(async (tx) => {
      const [replacementPallet] = await tx`INSERT INTO pallets (pallet_id,item_id,lot_number,lot_id,wrr_item_id,carton_count,status,location_id,handling_unit_type)
        VALUES ('OUT-DISP-REPLACEMENT',NULL,NULL,NULL,NULL,10,'active',NULL,'pallet') RETURNING id`;
      const [replacement] = await tx`INSERT INTO outbound_pallet_manifests (client_request_id,pick_list_id,pallet_id,status,created_by_user_id,frozen_by_user_id,frozen_at)
        VALUES (${U(105)},${pickListId},${String(replacementPallet.id)},'draft',${OPENER},NULL,NULL) RETURNING id`;
      for (const row of replacementLines) {
        const [manifestLine] = await tx`INSERT INTO outbound_pallet_manifest_lines
          (manifest_id,pick_list_item_id,item_id,lot_id,item_code_snapshot,lot_number_snapshot,cartons_expected,quantity_expected,spq_snapshot)
          VALUES (${String(replacement.id)},${row.line},${row.item},${row.lot},'ITEM-PF1',${row.lotNumber},${row.cartons},${row.cartons * 10},10) RETURNING id`;
        const [manifestSource] = await tx`INSERT INTO outbound_pallet_manifest_sources (manifest_line_id,pallet_pick_allocation_id,cartons,quantity)
          VALUES (${String(manifestLine.id)},${row.allocation},${row.cartons},${row.cartons * 10}) RETURNING id`;
        await tx`INSERT INTO outbound_pallet_staging_contents
          (manifest_id,manifest_line_id,manifest_source_id,allocation_id,outbound_pallet_id,source_pallet_id,source_content_id,source_location_id,item_id,lot_id,spq_snapshot,cartons_staged,quantity_staged,created_by_user_id)
          VALUES (${String(replacement.id)},${String(manifestLine.id)},${String(manifestSource.id)},${row.allocation},${String(replacementPallet.id)},${row.sourcePallet},${row.content},${row.location},${row.item},${row.lot},10,${row.cartons},${row.cartons * 10},${OPENER})`;
        await tx`INSERT INTO outbound_pallet_observations
          (manifest_id,item_id,lot_id,item_code_snapshot,lot_number_snapshot,cartons_expected,quantity_expected,cartons_observed,quantity_observed,condition,counted_by_user_id)
          VALUES (${String(replacement.id)},${row.item},${row.lot},'ITEM-PF1',${row.lotNumber},${row.cartons},${row.cartons * 10},${row.cartons},${row.cartons * 10},'good',${VERIFIER})`;
      }
      await tx`UPDATE outbound_pallet_manifests SET status='frozen',frozen_by_user_id=${OPENER},frozen_at=now() WHERE id=${String(replacement.id)}`;
      return String(replacement.id);
    });
    const [links] = await sql`SELECT count(*)::int AS count FROM outbound_discrepancy_replacement_manifests WHERE discrepancy_id=${discrepancyId}`;
    expect(links.count).toBe(2);
    await asUserCommit(sql, VERIFIER, (tx) => tx`UPDATE outbound_pallet_manifests SET status='verified',verified_by_user_id=${VERIFIER},verified_at=now() WHERE id=${replacementId}`);
    const [caseStatus] = await sql`SELECT status FROM outbound_pallet_discrepancies WHERE id=${discrepancyId}`;
    expect(caseStatus.status).toBe("resolved");
  });
});
