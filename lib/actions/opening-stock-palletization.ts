"use server";

import { createHash } from "node:crypto";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { requirePermission } from "@/lib/rbac/guard";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import {
  reconcileOpeningPallets,
  type OpeningBalanceForPalletization,
  type OpeningPalletManifest,
} from "@/lib/migration/opening-pallet-reconciliation";

const deps = { getAuthenticatedSession, pool: rlsPool };
type Row = Record<string, unknown>;
type Tx = { execute(statement: unknown): Promise<unknown> };
function query(statement: string, params: unknown[] = []) {
  return { sql: statement, params };
}
function rows(result: unknown): Row[] {
  if (Array.isArray(result)) return result as Row[];
  const value = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(value) ? (value as Row[]) : [];
}
async function run(
  tx: Tx,
  statement: string,
  params: unknown[] = [],
): Promise<Row[]> {
  return rows(await tx.execute(query(statement, params)));
}
async function authorized() {
  const resolver = await createPageResolver();
  const [party, item, location] = await Promise.all([
    requirePermission(resolver, "parties.manage"),
    requirePermission(resolver, "items.manage"),
    requirePermission(resolver, "locations.manage"),
  ]);
  if (
    party.kind !== "authorized" ||
    item.kind !== "authorized" ||
    location.kind !== "authorized" ||
    !party.context.activeRoleKeys.includes("administrator")
  )
    return null;
  return party.context.userId;
}

export type OpeningPlanRow = {
  sourceRowId: string;
  sheetName: string;
  sourceRowNumber: number;
  organizationName: string;
  flowType: "vmi" | "trading" | "supplies";
  itemId: string;
  itemCode: string;
  itemName: string;
  ownerPartyId: string | null;
  ownerName: string | null;
  lotNumber: string;
  sourceLocationId: string;
  sourceLocationLabel: string;
  bookQuantity: number;
  countedQuantity: number | null;
  varianceResolutionNote: string | null;
  countAttested: boolean;
  spqSnapshot: number;
  itemVolumeCbm: number;
  uom: string;
  cutoffDate: string;
};
export type OpeningPlanPallet = OpeningPalletManifest & {
  issuedPalletId: string;
  status: "staged" | "committed";
  locationVerified: boolean;
};
export type OpeningPalletPlanResult =
  | {
      ok: true;
      rows: OpeningPlanRow[];
      pallets: OpeningPlanPallet[];
      storageLocations: Array<{
        id: string;
        label: string;
        zone: string;
        maxCbmCapacity: number | null;
      }>;
      unresolved: Array<{
        sourceRowId: string;
        sheetName: string;
        sourceRowNumber: number;
        reason: string;
      }>;
      reconciliation: ReturnType<typeof reconcileOpeningPallets>;
    }
  | { ok: false; error: string };

async function readOpeningRows(tx: Tx, batchId: string) {
  const sourceRows = await run(
    tx,
    `SELECT r.id AS "sourceRowId", r.sheet_name AS "sheetName", r.source_row_number AS "sourceRowNumber", r.status AS "rowStatus", r.normalized_data AS "normalizedData",
      s.flow_type AS "flowType", s.boundary_start_date AS "cutoffDate", org.name AS "organizationName"
    FROM public.migration_source_rows r
    JOIN public.migration_sheet_scopes s ON s.id=r.scope_id
    JOIN public.parties org ON org.id=s.organization_party_id
    WHERE r.batch_id=$1 AND r.phase='opening_snapshot'
    ORDER BY r.sheet_name,r.source_row_number`,
    [batchId],
  );
  const resolved: OpeningPlanRow[] = [];
  const unresolved: Array<{
    sourceRowId: string;
    sheetName: string;
    sourceRowNumber: number;
    reason: string;
  }> = [];
  for (const row of sourceRows) {
    const value = (row.normalizedData ?? {}) as Record<string, unknown>;
    const itemCode = String(value.item_code ?? "").trim();
    const lotNumber = String(value.lot_number ?? "").trim();
    const locationLabel = String(value.location ?? "").trim();
    const ownerName = String(value.owner_party ?? "").trim();
    const bookQuantity = Number(value.quantity);
    const items = itemCode
      ? await run(
          tx,
          'SELECT id,code,name,uom,spq,volume_cbm AS "volumeCbm",is_active FROM public.items WHERE lower(code)=lower($1)',
          [itemCode],
        )
      : [];
    const locations = locationLabel
      ? await run(
          tx,
          "SELECT id,label,zone,location_type,is_active FROM public.locations WHERE lower(label)=lower($1)",
          [locationLabel],
        )
      : [];
    const owners = ownerName
      ? await run(
          tx,
          "SELECT p.id,p.name FROM public.parties p WHERE (lower(p.name)=lower($1) OR lower(p.code)=lower($1)) AND p.is_active=true AND ($2 <> 'vmi' OR EXISTS (SELECT 1 FROM public.party_roles pr WHERE pr.party_id=p.id AND pr.role='supplier'))",
          [ownerName, row.flowType],
        )
      : [];
    const reasons: string[] = [];
    if (row.rowStatus !== "ready" && row.rowStatus !== "committed")
      reasons.push("The source row is incomplete and remains evidence.");
    if (!Number.isSafeInteger(bookQuantity) || bookQuantity <= 0)
      reasons.push("Book quantity must be a positive whole number.");
    if (items.length !== 1 || items[0].is_active !== true)
      reasons.push(
        items.length > 1
          ? "Item code matches more than one canonical item."
          : "Item code does not match one active canonical item.",
      );
    if (
      locations.length !== 1 ||
      locations[0].is_active !== true ||
      locations[0].location_type !== "storage"
    )
      reasons.push("Choose an exact active storage rack location.");
    if (!lotNumber || lotNumber.length > 100)
      reasons.push("An item-scoped lot number is required.");
    if (row.flowType === "vmi" && owners.length !== 1)
      reasons.push(
        owners.length > 1
          ? "VMI owner matches more than one party."
          : "An exact VMI owner party is required.",
      );
    if (row.flowType !== "vmi" && ownerName && owners.length !== 1)
      reasons.push("The mapped owner does not resolve to one active party.");
    if (reasons.length) {
      unresolved.push({
        sourceRowId: String(row.sourceRowId),
        sheetName: String(row.sheetName),
        sourceRowNumber: Number(row.sourceRowNumber),
        reason: reasons.join(" "),
      });
      continue;
    }
    const existing = await run(
      tx,
      `SELECT book_quantity AS "bookQuantity", counted_quantity AS "countedQuantity", count_attested AS "countAttested",variance_resolution_note AS "varianceResolutionNote"
      FROM public.migration_opening_counts WHERE batch_id=$1 AND source_row_id=$2`,
      [batchId, row.sourceRowId],
    );
    resolved.push({
      sourceRowId: String(row.sourceRowId),
      sheetName: String(row.sheetName),
      sourceRowNumber: Number(row.sourceRowNumber),
      organizationName: String(row.organizationName),
      flowType: row.flowType as OpeningPlanRow["flowType"],
      itemId: String(items[0].id),
      itemCode: String(items[0].code),
      itemName: String(items[0].name),
      ownerPartyId: owners[0] ? String(owners[0].id) : null,
      ownerName: owners[0] ? String(owners[0].name) : null,
      lotNumber,
      sourceLocationId: String(locations[0].id),
      sourceLocationLabel: String(locations[0].label),
      bookQuantity,
      countedQuantity: existing.length
        ? Number(existing[0].countedQuantity)
        : null,
      varianceResolutionNote:
        existing.length && existing[0].varianceResolutionNote != null
          ? String(existing[0].varianceResolutionNote)
          : null,
      countAttested: existing.length > 0 && existing[0].countAttested === true,
      spqSnapshot: Number(items[0].spq),
      itemVolumeCbm: Number(items[0].volumeCbm),
      uom: String(items[0].uom),
      cutoffDate: String(row.cutoffDate ?? ""),
    });
  }
  return { resolved, unresolved };
}

export async function getOpeningPalletPlan(
  batchId: string,
): Promise<OpeningPalletPlanResult> {
  if (!(await authorized()))
    return {
      ok: false,
      error: "You do not have permission to review opening stock.",
    };
  const result = await withRlsTransaction(deps, async (txRaw) => {
    const tx = txRaw as Tx;
    const batch = (
      await run(tx, "SELECT status FROM public.migration_batches WHERE id=$1", [
        batchId,
      ])
    )[0];
    if (!batch) return null;
    const { resolved: allResolved, unresolved } = await readOpeningRows(tx, batchId);
    let resolved = allResolved;
    if (batch.status === "committed") {
      const pending = await run(tx,"SELECT migration_source_row_id AS \"sourceRowId\" FROM public.lots WHERE migration_batch_id=$1 AND status='staged' AND migration_source_row_id IS NOT NULL",[batchId]);
      const pendingIds = new Set(pending.map((row) => String(row.sourceRowId)));
      resolved = allResolved.filter((row) => pendingIds.has(row.sourceRowId));
    }
    const staged = await run(
      tx,
      `SELECT m.client_key AS "clientKey",m.issued_pallet_id AS "issuedPalletId",m.location_id AS "locationId",m.status,m.location_verified_at AS "locationVerifiedAt",
        c.source_row_id AS "sourceRowId",c.quantity
      FROM public.migration_opening_manifests m LEFT JOIN public.migration_opening_manifest_contents c ON c.manifest_id=m.id
      WHERE m.batch_id=$1 AND ($2 <> 'committed' OR m.status='staged') ORDER BY m.created_at,m.id`,
      [batchId,batch.status],
    );
    const palletMap = new Map<string, OpeningPlanPallet>();
    for (const row of staged) {
      const key = String(row.clientKey);
      const pallet = palletMap.get(key) ?? {
        clientKey: key,
        issuedPalletId: String(row.issuedPalletId),
        locationId: String(row.locationId),
        status: row.status as "staged" | "committed",
        locationVerified: row.locationVerifiedAt != null,
        contents: [],
      };
      if (row.sourceRowId)
        pallet.contents.push({
          sourceRowId: String(row.sourceRowId),
          quantity: Number(row.quantity),
        });
      palletMap.set(key, pallet);
    }
    const storageLocations = await run(
      tx,
      `SELECT l.id,l.label,l.zone,l.max_cbm_capacity AS "maxCbmCapacity"
      FROM public.locations l WHERE l.is_active=true AND l.location_type='storage'
        AND NOT EXISTS (SELECT 1 FROM public.pallets p WHERE p.location_id=l.id AND p.status='active')
      ORDER BY l.zone,l.label`,
    );
    const balances: OpeningBalanceForPalletization[] = resolved.map((row) => ({
      sourceRowId: row.sourceRowId,
      itemId: row.itemId,
      lotId: row.lotNumber,
      locationId: row.sourceLocationId,
      bookQuantity: row.bookQuantity,
      countedQuantity: row.countAttested ? row.countedQuantity : null,
      varianceResolution: row.varianceResolutionNote,
    }));
    const reconciliation = reconcileOpeningPallets(balances, [
      ...palletMap.values(),
    ]);
    return {
      resolved,
      unresolved,
      pallets: [...palletMap.values()],
      storageLocations: storageLocations.map((l) => ({
        id: String(l.id),
        label: String(l.label),
        zone: String(l.zone),
        maxCbmCapacity:
          l.maxCbmCapacity == null ? null : Number(l.maxCbmCapacity),
      })),
      reconciliation,
      status: batch.status,
    };
  });
  if (result.kind === "unauthenticated")
    return { ok: false, error: "Your session is no longer authenticated." };
  if (!result.value)
    return { ok: false, error: "The migration batch could not be found." };
  return {
    ok: true,
    rows: result.value.resolved,
    pallets: result.value.pallets,
    storageLocations: result.value.storageLocations,
    unresolved: result.value.unresolved,
    reconciliation: result.value.reconciliation,
  };
}

export type SaveOpeningPalletPlanInput = {
  batchId: string;
  counts: Array<{
    sourceRowId: string;
    countedQuantity: number;
    varianceResolutionNote?: string;
  }>;
  pallets: Array<{
    clientKey: string;
    locationId: string;
    contents: Array<{ sourceRowId: string; quantity: number }>;
  }>;
};
export async function saveOpeningPalletPlan(
  input: SaveOpeningPalletPlanInput,
): Promise<
  | {
      ok: true;
      reconciliation: ReturnType<typeof reconcileOpeningPallets>;
      pallets: OpeningPlanPallet[];
    }
  | { ok: false; error: string }
> {
  if (!(await authorized()))
    return {
      ok: false,
      error: "You do not have permission to save an opening-stock plan.",
    };
  const result = await withRlsTransaction(deps, async (txRaw, session) => {
    const tx = txRaw as Tx;
    const batch = (
      await run(
        tx,
    "SELECT status,import_type AS \"importType\" FROM public.migration_batches WHERE id=$1 FOR UPDATE",
        [input.batchId],
      )
    )[0];
    if (!batch || (batch.status !== "staged" && batch.status !== "committed"))
      return {
        ok: false as const,
        error: "Only a staged or committed migration can save its opening-stock plan.",
      };
    const isCommitted = batch.status === "committed";
    const { resolved: allResolved, unresolved } = await readOpeningRows(tx, input.batchId);
    let resolved = allResolved;
    if (isCommitted) {
      const pendingRows = await run(tx,"SELECT migration_source_row_id AS \"sourceRowId\" FROM public.lots WHERE migration_batch_id=$1 AND status='staged' AND migration_source_row_id IS NOT NULL",[input.batchId]);
      const pendingIds = new Set(pendingRows.map((row) => String(row.sourceRowId)));
      resolved = allResolved.filter((row) => pendingIds.has(row.sourceRowId));
    }
    if (unresolved.length || resolved.length !== input.counts.length)
      return {
        ok: false as const,
        error:
          "Resolve every opening row to one active item, owner where required, lot, and storage location before counting.",
      };
    const rowMap = new Map(resolved.map((row) => [row.sourceRowId, row]));
    const countMap = new Map<string, number>();
    const varianceNotes = new Map<string, string>();
    if (input.counts.length > 5000 || input.pallets.length > 500) {
      return {
        ok: false as const,
        error:
          "The opening plan exceeds its row or pallet limit. Split this workbook into smaller batches.",
      };
    }
    for (const count of input.counts) {
      if (
        !rowMap.has(count.sourceRowId) ||
        !Number.isSafeInteger(count.countedQuantity) ||
        count.countedQuantity < 0 ||
        countMap.has(count.sourceRowId)
      )
        return {
          ok: false as const,
          error:
            "Each opening source row needs one non-negative whole-number physical count.",
        };
      countMap.set(count.sourceRowId, count.countedQuantity);
      if (count.varianceResolutionNote?.trim()) {
        if (count.varianceResolutionNote.trim().length > 1200) {
          return {
            ok: false as const,
            error: "A variance reason must be 1,200 characters or fewer.",
          };
        }
        varianceNotes.set(
          count.sourceRowId,
          count.varianceResolutionNote.trim(),
        );
      }
    }
    if (isCommitted) {
      const committedCounts = await run(
        tx,
        "SELECT source_row_id AS \"sourceRowId\",counted_quantity AS \"countedQuantity\",variance_resolution_note AS \"varianceResolutionNote\",count_attested AS \"countAttested\" FROM public.migration_opening_counts WHERE batch_id=$1 FOR UPDATE",
        [input.batchId],
      );
      const pendingCounts = committedCounts.filter((saved) => rowMap.has(String(saved.sourceRowId)));
      if (
        pendingCounts.length !== input.counts.length ||
        pendingCounts.some((saved) => {
          const requested = input.counts.find((count) => count.sourceRowId === String(saved.sourceRowId));
          return !requested || Number(saved.countedQuantity) !== requested.countedQuantity || saved.countAttested !== true || String(saved.varianceResolutionNote ?? "") !== String(requested.varianceResolutionNote?.trim() ?? "");
        })
      )
        return { ok: false as const, error: "Committed physical counts cannot be changed in the Pallet Builder." };
    }
    if (
      input.pallets.some(
        (pallet) => !/^[0-9a-f-]{36}$/i.test(pallet.clientKey),
      ) ||
      new Set(input.pallets.map((pallet) => pallet.clientKey)).size !==
        input.pallets.length
    )
      return {
        ok: false as const,
        error: "Each physical pallet needs a unique manifest key.",
      };
    const locationIds = input.pallets.map((pallet) => pallet.locationId);
    if (new Set(locationIds).size !== locationIds.length)
      return {
        ok: false as const,
        error:
          "Each active storage position can hold one pallet. Choose a different location for each physical pallet.",
      };
    for (const locationId of locationIds) {
      const location = (
        await run(
          tx,
          "SELECT l.id FROM public.locations l WHERE l.id=$1 AND l.is_active=true AND l.location_type='storage' AND NOT EXISTS (SELECT 1 FROM public.pallets p WHERE p.location_id=l.id AND p.status='active')",
          [locationId],
        )
      )[0];
      if (!location)
        return {
          ok: false as const,
          error:
            "Every physical pallet needs an exact active storage rack location.",
        };
    }
    for (const pallet of input.pallets) {
      for (const content of pallet.contents) {
        const row = rowMap.get(content.sourceRowId);
        if (!row || !Number.isSafeInteger(content.quantity) || content.quantity <= 0)
          return {
            ok: false as const,
            error:
              "Pallet contents must reference an opening row and contain a positive whole-unit quantity.",
          };
        if (row.sourceLocationId !== pallet.locationId)
          return { ok: false as const, error: "Choose the storage position already assigned to this opening row." };
      }
    }
    const plans = input.pallets.map((pallet) => ({
      clientKey: pallet.clientKey,
      locationId: pallet.locationId,
      contents: pallet.contents,
    }));
    const balances: OpeningBalanceForPalletization[] = resolved.map((row) => ({
      sourceRowId: row.sourceRowId,
      itemId: row.itemId,
      lotId: row.lotNumber,
      locationId: row.sourceLocationId,
      bookQuantity: row.bookQuantity,
      countedQuantity: countMap.get(row.sourceRowId) ?? null,
      varianceResolution: varianceNotes.get(row.sourceRowId),
    }));
    const reconciliation = reconcileOpeningPallets(balances, plans);
    const previousManifests = await run(
      tx,
      "SELECT client_key AS \"clientKey\",issued_pallet_id AS \"issuedPalletId\" FROM public.migration_opening_manifests WHERE batch_id=$1 AND status='staged' FOR UPDATE",
      [input.batchId],
    );
    const previousIdByKey = new Map(previousManifests.map((manifest) => [String(manifest.clientKey),String(manifest.issuedPalletId)]));
    const nextKeys = new Set(input.pallets.map((pallet) => pallet.clientKey));
    const retiredPalletIds = previousManifests
      .filter((manifest) => !nextKeys.has(String(manifest.clientKey)))
      .map((manifest) => String(manifest.issuedPalletId));
    await run(
      tx,
      "DELETE FROM public.migration_opening_manifests WHERE batch_id=$1 AND status='staged'",
      [input.batchId],
    );
    if (!isCommitted) await run(
      tx,
      "DELETE FROM public.migration_opening_counts WHERE batch_id=$1",
      [input.batchId],
    );
    for (const opening of isCommitted ? [] : resolved)
      await run(
        tx,
        `INSERT INTO public.migration_opening_counts(batch_id,source_row_id,flow_type,item_id,owner_party_id,lot_number,source_location_id,book_quantity,counted_quantity,variance_resolution_note,variance_resolved_by_user_id,variance_resolved_at,spq_snapshot,count_attested)
      SELECT $1,$2,s.flow_type,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $9 IS NULL THEN NULL ELSE $10 END,CASE WHEN $9 IS NULL THEN NULL ELSE now() END,$11,true FROM public.migration_source_rows r JOIN public.migration_sheet_scopes s ON s.id=r.scope_id WHERE r.id=$2`,
        [
          input.batchId,
          opening.sourceRowId,
          opening.itemId,
          opening.ownerPartyId,
          opening.lotNumber,
          opening.sourceLocationId,
          opening.bookQuantity,
          countMap.get(opening.sourceRowId),
          varianceNotes.get(opening.sourceRowId) ?? null,
          varianceNotes.has(opening.sourceRowId) ? session.userId : null,
          opening.spqSnapshot,
        ],
      );
    const saved: OpeningPlanPallet[] = [];
    for (const pallet of input.pallets) {
      let id = previousIdByKey.get(pallet.clientKey);
      if (!id) {
        const issued = (
          await run(tx, "SELECT public.issue_pallet_id() AS id")
        )[0];
        if (!issued?.id) throw new Error("pallet_id_unavailable");
        id = String(issued.id);
      }
      const inserted = (
        await run(
          tx,
          `INSERT INTO public.migration_opening_manifests(batch_id,client_key,issued_pallet_id,location_id,created_by_user_id)
        VALUES ($1,$2,$3,$4,$5) RETURNING id`,
          [
            input.batchId,
            pallet.clientKey,
            id,
            pallet.locationId,
            session.userId,
          ],
        )
      )[0];
      for (const content of pallet.contents) {
        const opening = rowMap.get(content.sourceRowId)!;
        await run(
          tx,
          "INSERT INTO public.migration_opening_manifest_contents(batch_id,manifest_id,source_row_id,quantity,carton_count,loose_quantity,spq_snapshot) VALUES ($1,$2,$3,$4,$5,$6,$7)",
          [
            input.batchId,
            inserted.id,
            content.sourceRowId,
            content.quantity,
            Math.floor(content.quantity / opening.spqSnapshot),
            content.quantity % opening.spqSnapshot,
            opening.spqSnapshot,
          ],
        );
      }
      saved.push({
        ...pallet,
        issuedPalletId: id,
        status: "staged",
        locationVerified: false,
      });
    }
    if (retiredPalletIds.length > 0)
      await run(
        tx,
        `INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,audit_module,audit_severity,after_data,correlation_id)
         VALUES($1,'administrator','migration.opening_pallet_plan_updated','migration_batch',$2,'floor_stock','warning',$3::jsonb,$4)`,
        [session.userId,input.batchId,JSON.stringify({ retiredPalletIds }),crypto.randomUUID()],
      );
    return { ok: true as const, reconciliation, pallets: saved };
  });
  if (result.kind === "unauthenticated")
    return { ok: false, error: "Your session is no longer authenticated." };
  return result.value;
}

export async function verifyOpeningPalletScan(
  batchId: string,
  clientKey: string,
  scannedPalletId: string,
  scannedLocationId: string,
): Promise<{ ok: boolean; error?: string }> {
  const userId = await authorized();
  if (!userId)
    return {
      ok: false,
      error: "You do not have permission to verify migration pallets.",
    };
  const result = await withRlsTransaction(deps, async (txRaw) => {
    const tx = txRaw as Tx;
    const row = (
      await run(
        tx,
        "SELECT m.id,m.issued_pallet_id,m.location_id,l.label FROM public.migration_opening_manifests m JOIN public.locations l ON l.id=m.location_id WHERE m.batch_id=$1 AND m.client_key=$2 AND m.status='staged' FOR UPDATE OF m",
        [batchId, clientKey],
      )
    )[0];
    const locationMatches =
      row &&
      (String(row.location_id) === scannedLocationId.trim() ||
        String(row.label).trim().toLowerCase() ===
          scannedLocationId.trim().toLowerCase());
    const palletMatches =
      row &&
      String(row.issued_pallet_id).trim().toLowerCase() ===
        scannedPalletId.trim().toLowerCase();
    if (!locationMatches || !palletMatches) return false;
    await run(
      tx,
      "UPDATE public.migration_opening_manifests SET location_verified_by_user_id=$2,location_verified_at=now(),updated_at=now() WHERE id=$1",
      [row.id, userId],
    );
    return true;
  });
  if (result.kind === "unauthenticated")
    return { ok: false, error: "Your session is no longer authenticated." };
  return result.value
    ? { ok: true }
    : {
        ok: false,
        error:
          "The scanned Pallet ID and location do not match this staged manifest.",
      };
}

export async function commitOpeningPallets(
  txRaw: unknown,
  batchId: string,
  userId: string,
): Promise<
  | { ok: true; openingRows: number; palletCount: number }
  | { ok: false; error: string }
> {
  const tx = txRaw as Tx;
  const batch = (
    await run(
      tx,
      "SELECT status FROM public.migration_batches WHERE id=$1 FOR UPDATE",
      [batchId],
    )
  )[0];
  if (!batch || batch.status !== "approved")
    return {
      ok: false,
      error: "Approve the staged batch before posting opening stock.",
    };
  const stagedRows = await readOpeningRows(tx, batchId);
  if (!stagedRows.resolved.length && !stagedRows.unresolved.length)
    return { ok: true, openingRows: 0, palletCount: 0 };
  if (stagedRows.unresolved.length)
    return {
      ok: false,
      error: "Resolve every opening source row before posting stock.",
    };
  const counts = await run(
    tx,
    `SELECT c.source_row_id AS "sourceRowId",c.item_id AS "itemId",c.lot_number AS "lotNumber",c.flow_type AS "flowType",c.owner_party_id AS "ownerPartyId",c.source_location_id AS "sourceLocationId",c.book_quantity AS "bookQuantity",c.counted_quantity AS "countedQuantity",c.variance_resolution_note AS "varianceResolutionNote",c.spq_snapshot AS "spqSnapshot",c.count_attested AS "countAttested",s.boundary_start_date AS "cutoffDate"
    FROM public.migration_opening_counts c JOIN public.migration_source_rows r ON r.id=c.source_row_id JOIN public.migration_sheet_scopes s ON s.id=r.scope_id
    WHERE c.batch_id=$1 ORDER BY c.source_row_id FOR UPDATE OF c`,
    [batchId],
  );
  const manifests = await run(
    tx,
    `SELECT m.id,m.client_key AS "clientKey",m.issued_pallet_id AS "issuedPalletId",m.location_id AS "locationId",m.status,m.parent_manifest_id AS "parentManifestId",m.location_verified_at AS "locationVerifiedAt",l.label,l.is_active AS "isActive",l.location_type AS "locationType",l.max_cbm_capacity AS "maxCbmCapacity"
    FROM public.migration_opening_manifests m JOIN public.locations l ON l.id=m.location_id WHERE m.batch_id=$1 ORDER BY m.id FOR UPDATE OF m`,
    [batchId],
  );
  if (
    counts.length !== stagedRows.resolved.length ||
    !counts.length ||
    counts.some((row) => row.countAttested !== true)
  )
    return {
      ok: false,
      error:
        "Enter and attest every opening physical count before posting stock.",
    };
  // Opening stock may commit before a physical pallet is built. Keep each
  // source row on its own staged lot so activation cannot affect old stock
  // that happens to share the same item and lot number.
  if (manifests.length === 0) {
    const sourceLocations = [...new Set(counts.map((row) => String(row.sourceLocationId)))];
    for (const locationId of sourceLocations) {
      const occupied = await run(
        tx,
        `SELECT EXISTS(SELECT 1 FROM public.pallets p WHERE p.location_id=$1 AND p.status='active') OR EXISTS(SELECT 1 FROM public.lot_location_balances b WHERE b.location_id=$1 AND b.qty_remaining>0) AS occupied`,
        [locationId],
      );
      if (occupied[0]?.occupied === true)
        return { ok: false, error: "An opening-stock position already contains inventory or an active pallet. Resolve the position before migration or choose another mapped location." };
    }
    for (const opening of counts) {
      const quantity = Number(opening.countedQuantity);
      if (quantity <= 0) continue;
      const sourceRowId = String(opening.sourceRowId);
      const insertedLot = (
        await run(
          tx,
          batch.importType === "opening_inventory"
            ? `INSERT INTO public.lots(lot_number,migration_batch_id,migration_source_row_id,item_id,flow_type,owner_party_id,status,spq_snapshot,created_at)
               SELECT $1,$2,$3,$4,$5,$6,'staged',$7,(r.normalized_data->>'movement_date')::date::timestamp AT TIME ZONE 'UTC'
               FROM public.migration_source_rows r WHERE r.id=$3 RETURNING id`
            : `INSERT INTO public.lots(lot_number,migration_batch_id,migration_source_row_id,item_id,flow_type,owner_party_id,status,spq_snapshot)
               VALUES($1,$2,$3,$4,$5,$6,'staged',$7) RETURNING id`,
          [opening.lotNumber,batchId,sourceRowId,opening.itemId,opening.flowType,opening.ownerPartyId,opening.spqSnapshot],
        )
      )[0];
      if (!insertedLot?.id)
        return { ok: false, error: "A pending opening lot could not be created." };
      const lotId = String(insertedLot.id);
      await run(
        tx,
        `INSERT INTO public.lot_location_balances(lot_id,location_id,qty_received,qty_remaining,qty_committed)
         VALUES($1,$2,$3,$3,0)`,
        [lotId,opening.sourceLocationId,quantity],
      );
      const key = createHash("sha256").update(`${batchId}:${sourceRowId}:${opening.sourceLocationId}`).digest("hex").slice(0,20).toUpperCase();
      await run(
        tx,
        `INSERT INTO public.inventory_transactions(transaction_number,lot_id,item_id,movement_type,to_location_id,qty,flow_type,origin_type,migration_batch_id,migration_source_row_id,recorded_by_user_id,source_performer_status,affects_current_stock,occurred_at)
         VALUES($1,$2,$3,'inventory_reconciliation',$4,$5,$6,'historical_import',$7,$8,$9,'not_supplied',true,$10)`,
        [`MIG-OPEN-${key}`,lotId,opening.itemId,opening.sourceLocationId,quantity,opening.flowType,batchId,sourceRowId,userId,new Date(`${String(opening.cutoffDate)}T00:00:00.000Z`)],
      );
    }
    await run(
      tx,
      `INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,audit_module,audit_severity,after_data,correlation_id)
       VALUES($1,'administrator','migration.opening_stock_committed','migration_batch',$2,'floor_stock','warning',$3::jsonb,$4)`,
      [userId,batchId,JSON.stringify({ palletization: "pending", sourceRows: counts.length, quantity: counts.reduce((sum,row) => sum + Number(row.countedQuantity),0) }),crypto.randomUUID()],
    );
    await run(tx,"UPDATE public.migration_source_rows SET status='committed' WHERE batch_id=$1 AND phase='opening_snapshot' AND status='ready'",[batchId]);
    return { ok: true, openingRows: counts.length, palletCount: 0 };
  }
  const contentRows = await run(
    tx,
    `SELECT c.manifest_id AS "manifestId",c.source_row_id AS "sourceRowId",c.quantity,c.carton_count AS "cartonCount",c.spq_snapshot AS "spqSnapshot" FROM public.migration_opening_manifest_contents c JOIN public.migration_opening_manifests m ON m.id=c.manifest_id WHERE m.batch_id=$1 ORDER BY c.manifest_id,c.source_row_id`,
    [batchId],
  );
  const countMap = new Map(counts.map((row) => [String(row.sourceRowId), row]));
  const planPallets: OpeningPalletManifest[] = manifests.map((manifest) => ({
    clientKey: String(manifest.clientKey),
    locationId: String(manifest.locationId),
    contents: contentRows
      .filter((content) => String(content.manifestId) === String(manifest.id))
      .map((content) => ({
        sourceRowId: String(content.sourceRowId),
        quantity: Number(content.quantity),
      })),
  }));
  const reconciliation = reconcileOpeningPallets(
    counts.map((row) => ({
      sourceRowId: String(row.sourceRowId),
      itemId: String(row.itemId),
      lotId: String(row.lotNumber),
      locationId: String(row.sourceLocationId),
      bookQuantity: Number(row.bookQuantity),
      countedQuantity: Number(row.countedQuantity),
      varianceResolution: row.varianceResolutionNote
        ? String(row.varianceResolutionNote)
        : null,
    })),
    planPallets,
  );
  if (!reconciliation.complete)
    return {
      ok: false,
      error:
        "Opening counts and pallet manifests do not reconcile. Resolve every variance and unassigned quantity before committing.",
    };
  const locationIds = new Set<string>();
  for (const manifest of manifests) {
    const locationId = String(manifest.locationId);
    if (
      manifest.isActive !== true ||
      manifest.locationType !== "storage" ||
      locationIds.has(locationId) ||
      manifest.locationVerifiedAt == null
    )
      return {
        ok: false,
        error:
          "Each pallet must use a unique active storage location and have a verified Pallet ID/location scan.",
      };
    locationIds.add(locationId);
    const occupied = await run(
      tx,
      "SELECT id FROM public.pallets WHERE location_id=$1 AND status='active' LIMIT 1 FOR UPDATE",
      [locationId],
    );
    if (occupied.length)
      return {
        ok: false,
        error: `Storage position ${String(manifest.label)} is already occupied by an active pallet.`,
      };
  }
  // Preflight every manifest before creating lots or canonical pallets. Any
  // expected user-correctable failure must leave the canonical database untouched.
  for (const manifest of manifests) {
    const contents = contentRows.filter(
      (content) => String(content.manifestId) === String(manifest.id),
    );
    if (!contents.length)
      return {
        ok: false,
        error: "A physical pallet manifest cannot be empty.",
      };
    const palletVolume = contents.reduce((sum, content) => {
      const item = stagedRows.resolved.find(
        (row) => row.sourceRowId === String(content.sourceRowId),
      );
      return (
        sum +
        Math.ceil(Number(content.quantity) / Number(content.spqSnapshot)) *
          Number(item?.itemVolumeCbm ?? 0)
      );
    }, 0);
    if (
      !Number.isFinite(Number(manifest.maxCbmCapacity)) ||
      Number(manifest.maxCbmCapacity) <= 0 ||
      palletVolume > Number(manifest.maxCbmCapacity) + 1e-9
    )
      return {
        ok: false,
        error: `Pallet at ${String(manifest.label)} exceeds the storage position's CBM capacity.`,
      };
  }
  const lotIdentityKeys = new Set(
    counts
      .filter((row) => Number(row.countedQuantity) > 0)
      .map(
        (row) =>
          `${row.itemId}|${row.flowType}|${row.ownerPartyId ?? ""}|${String(row.lotNumber).toLowerCase()}`,
      ),
  );
  for (const identity of lotIdentityKeys) {
    const [itemId, flowType, ownerPartyId, ...lotParts] = identity.split("|");
    const lotNumber = lotParts.join("|");
    await run(tx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      identity,
    ]);
    const matches = await run(
      tx,
      `SELECT id FROM public.lots WHERE item_id=$1 AND flow_type=$2 AND owner_party_id IS NOT DISTINCT FROM NULLIF($3,'')::uuid AND lower(lot_number)=lower($4) ORDER BY created_at DESC LIMIT 2 FOR UPDATE`,
      [itemId, flowType, ownerPartyId, lotNumber],
    );
    if (matches.length > 1)
      return {
        ok: false,
        error: `Lot ${lotNumber} matches multiple canonical lots for the item and owner.`,
      };
  }
  const lotIds = new Map<string, { id: string; wrrItemId: string | null }>();
  for (const opening of counts) {
    if (Number(opening.countedQuantity) === 0) continue;
    const key = `${opening.itemId}|${opening.flowType}|${opening.ownerPartyId ?? ""}|${String(opening.lotNumber).toLowerCase()}`;
    let lot = lotIds.get(key);
    if (!lot) {
      const existing = await run(
        tx,
        `SELECT id,wrr_item_id AS "wrrItemId" FROM public.lots WHERE item_id=$1 AND flow_type=$2 AND owner_party_id IS NOT DISTINCT FROM $3 AND lower(lot_number)=lower($4) ORDER BY created_at DESC LIMIT 2 FOR UPDATE`,
        [
          opening.itemId,
          opening.flowType,
          opening.ownerPartyId,
          opening.lotNumber,
        ],
      );
      if (existing[0])
        lot = {
          id: String(existing[0].id),
          wrrItemId: existing[0].wrrItemId
            ? String(existing[0].wrrItemId)
            : null,
        };
      else {
        const inserted = (
          await run(
            tx,
            `INSERT INTO public.lots(lot_number,migration_batch_id,migration_source_row_id,item_id,flow_type,owner_party_id,status,spq_snapshot)
          VALUES($1,$2,$3,$4,$5,$6,'available',$7) RETURNING id`,
            [
              opening.lotNumber,
              batchId,
              opening.sourceRowId,
              opening.itemId,
              opening.flowType,
              opening.ownerPartyId,
              opening.spqSnapshot,
            ],
          )
        )[0];
        lot = { id: String(inserted.id), wrrItemId: null };
      }
      lotIds.set(key, lot);
    }
  }
  const now = new Date();
  const transactionRows = new Map<
    string,
    { opening: Row; lotId: string; locationId: string; quantity: number }
  >();
  for (const content of contentRows) {
    const opening = countMap.get(String(content.sourceRowId))!;
    const manifest = manifests.find(
      (item) => String(item.id) === String(content.manifestId),
    )!;
    const lotKey = `${opening.itemId}|${opening.flowType}|${opening.ownerPartyId ?? ""}|${String(opening.lotNumber).toLowerCase()}`;
    const lot = lotIds.get(lotKey)!;
    const locationId = String(manifest.locationId);
    const transactionKey = `${content.sourceRowId}|${locationId}`;
    const transaction = transactionRows.get(transactionKey) ?? {
      opening,
      lotId: lot.id,
      locationId,
      quantity: 0,
    };
    transaction.quantity += Number(content.quantity);
    transactionRows.set(transactionKey, transaction);
  }
  for (const manifest of manifests) {
    const contents = contentRows.filter(
      (content) => String(content.manifestId) === String(manifest.id),
    );
    const cartonCount = contents.reduce(
      (sum, content) =>
        sum + Math.ceil(Number(content.quantity) / Number(content.spqSnapshot)),
      0,
    );
    const itemIds = new Set(
      contents.map((content) =>
        String(countMap.get(String(content.sourceRowId))!.itemId),
      ),
    );
    const lotKeys = new Set(
      contents.map((content) => {
        const opening = countMap.get(String(content.sourceRowId))!;
        return `${opening.itemId}|${opening.flowType}|${opening.ownerPartyId ?? ""}|${String(opening.lotNumber).toLowerCase()}`;
      }),
    );
    const pallet = (
      await run(
        tx,
        `INSERT INTO public.pallets(pallet_id,item_id,lot_number,lot_id,wrr_item_id,carton_count,location_id,migration_batch_id)
      VALUES($1,$2,$3,$4,NULL,$5,$6,$7) RETURNING id`,
        [
          manifest.issuedPalletId,
          itemIds.size === 1 ? [...itemIds][0] : null,
          lotKeys.size === 1
            ? String(countMap.get(String(contents[0].sourceRowId))!.lotNumber)
            : null,
          lotKeys.size === 1
            ? lotIds.get(
                `${countMap.get(String(contents[0].sourceRowId))!.itemId}|${countMap.get(String(contents[0].sourceRowId))!.flowType}|${countMap.get(String(contents[0].sourceRowId))!.ownerPartyId ?? ""}|${String(countMap.get(String(contents[0].sourceRowId))!.lotNumber).toLowerCase()}`,
              )!.id
            : null,
          cartonCount,
          manifest.locationId,
          batchId,
        ],
      )
    )[0];
    for (const content of contents) {
      const opening = countMap.get(String(content.sourceRowId))!;
      const lotKey = `${opening.itemId}|${opening.flowType}|${opening.ownerPartyId ?? ""}|${String(opening.lotNumber).toLowerCase()}`;
      const lot = lotIds.get(lotKey)!;
      const [palletContent] = await run(
        tx,
        `INSERT INTO public.pallet_contents(pallet_id,wrr_item_id,migration_batch_id,migration_source_row_id,item_id,lot_id,carton_count,quantity,remaining_carton_count,remaining_quantity,spq_snapshot)
        VALUES($1,NULL,$2,$3,$4,$5,$6,$7,$6,$7,$8) RETURNING id`,
        [
          pallet.id,
          batchId,
          content.sourceRowId,
          opening.itemId,
          lot.id,
          Math.ceil(Number(content.quantity) / Number(content.spqSnapshot)),
          content.quantity,
          content.spqSnapshot,
        ],
      );
      const stagedItem = stagedRows.resolved.find(
        (row) => row.sourceRowId === String(content.sourceRowId),
      )!;
      const physicalCartons = Math.ceil(
        Number(content.quantity) / Number(content.spqSnapshot),
      );
      const looseQuantity =
        Number(content.quantity) % Number(content.spqSnapshot);
      await run(
        tx,
        `INSERT INTO public.pallet_location_allocations(pallet_uuid,pallet_content_id,wrr_item_id,migration_batch_id,migration_source_row_id,item_id,item_code,lot_id,lot_number,location_id,carton_count,quantity,loose_quantity,spq_snapshot,unit_cbm,committed_by_user_id)
        VALUES($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          pallet.id,
          palletContent.id,
          batchId,
          content.sourceRowId,
          opening.itemId,
          stagedItem.itemCode,
          lot.id,
          opening.lotNumber,
          manifest.locationId,
          physicalCartons,
          content.quantity,
          looseQuantity,
          content.spqSnapshot,
          stagedItem.itemVolumeCbm,
          userId,
        ],
      );
      await run(
        tx,
        `INSERT INTO public.lot_location_balances(lot_id,location_id,qty_received,qty_remaining,qty_committed)
        VALUES($1,$2,$3,$3,0) ON CONFLICT (lot_id,location_id) DO UPDATE SET qty_received=public.lot_location_balances.qty_received+EXCLUDED.qty_received,qty_remaining=public.lot_location_balances.qty_remaining+EXCLUDED.qty_remaining,version=public.lot_location_balances.version+1,updated_at=now()`,
        [lot.id, manifest.locationId, content.quantity],
      );
    }
    await run(
      tx,
      "INSERT INTO public.pallet_events(pallet_id,event_type,event_data,actor_user_id) VALUES($1,'opening_migration_committed',$2::jsonb,$3)",
      [
        pallet.id,
        JSON.stringify({
          migrationBatchId: batchId,
          manifestId: manifest.id,
          locationId: manifest.locationId,
          sourceRows: contents.map((content) => content.sourceRowId),
        }),
        userId,
      ],
    );
    await run(
      tx,
      "UPDATE public.migration_opening_manifests SET pallet_id=$2,status='committed',updated_at=$3 WHERE id=$1",
      [manifest.id, pallet.id, now],
    );
  }
  for (const transaction of transactionRows.values()) {
    const opening = transaction.opening;
    const key = createHash("sha256")
      .update(`${batchId}:${opening.sourceRowId}:${transaction.locationId}`)
      .digest("hex")
      .slice(0, 20)
      .toUpperCase();
    await run(
      tx,
      `INSERT INTO public.inventory_transactions(transaction_number,lot_id,item_id,movement_type,to_location_id,qty,flow_type,origin_type,migration_batch_id,migration_source_row_id,recorded_by_user_id,source_performer_status,affects_current_stock,occurred_at)
      VALUES($1,$2,$3,'inventory_reconciliation',$4,$5,$6,'historical_import',$7,$8,$9,'not_supplied',true,$10)`,
      [
        `MIG-OPEN-${key}`,
        transaction.lotId,
        transaction.opening.itemId,
        transaction.locationId,
        transaction.quantity,
        transaction.opening.flowType,
        batchId,
        transaction.opening.sourceRowId,
        userId,
        new Date(`${String(transaction.opening.cutoffDate)}T00:00:00.000Z`),
      ],
    );
  }
  await run(
    tx,
    `INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,audit_module,audit_severity,after_data,correlation_id)
    VALUES($1,'administrator','migration.opening_stock_committed','migration_batch',$2,'floor_stock','warning',$3::jsonb,$4)`,
    [
      userId,
      batchId,
      JSON.stringify({
        palletCount: manifests.length,
        sourceRows: counts.length,
        quantity: counts.reduce(
          (sum, row) => sum + Number(row.countedQuantity),
          0,
        ),
        resolvedVariances: counts
          .filter((row) => row.varianceResolutionNote)
          .map((row) => ({
            sourceRowId: row.sourceRowId,
            bookQuantity: row.bookQuantity,
            countedQuantity: row.countedQuantity,
            reason: row.varianceResolutionNote,
          })),
      }),
      crypto.randomUUID(),
    ],
  );
  await run(
    tx,
    "UPDATE public.migration_source_rows SET status='committed' WHERE batch_id=$1 AND phase='opening_snapshot' AND status='ready'",
    [batchId],
  );
  return {
    ok: true,
    openingRows: counts.length,
    palletCount: manifests.length,
  };
}

/** Confirm saved physical manifests after opening stock has already committed. */
export async function buildOpeningPallets(
  batchId: string,
  physicalContentsConfirmed: boolean,
): Promise<
  | { ok: true; palletCount: number; assignedQuantity: number; pendingQuantity: number }
  | { ok: false; error: string }
> {
  const userId = await authorized();
  if (!userId)
    return { ok: false, error: "You do not have permission to build opening-stock pallets." };
  if (physicalContentsConfirmed !== true)
    return { ok: false, error: "Confirm the physical pallet contents before building." };
  const result = await withRlsTransaction(deps, async (txRaw) => {
    const tx = txRaw as Tx;
    const batch = (await run(tx,"SELECT status FROM public.migration_batches WHERE id=$1 FOR UPDATE",[batchId]))[0];
    if (!batch || batch.status !== "committed")
      return { ok: false as const, error: "Commit the migration before building its pallets." };
    const manifests = await run(tx,`SELECT m.id,m.client_key AS "clientKey",m.issued_pallet_id AS "issuedPalletId",m.location_id AS "locationId",m.status,m.location_verified_at AS "locationVerifiedAt",l.label,l.is_active AS "isActive",l.location_type AS "locationType",l.max_cbm_capacity AS "maxCbmCapacity" FROM public.migration_opening_manifests m JOIN public.locations l ON l.id=m.location_id WHERE m.batch_id=$1 AND m.status='staged' ORDER BY m.id FOR UPDATE OF m`,[batchId]);
    const pendingSourceRows = await run(tx,"SELECT migration_source_row_id AS \"sourceRowId\" FROM public.lots WHERE migration_batch_id=$1 AND status='staged' AND migration_source_row_id IS NOT NULL FOR UPDATE",[batchId]);
    if (!manifests.length) {
      if (pendingSourceRows.length)
        return { ok: false as const, error: "Add and save at least one physical pallet before building." };
      const built = await run(tx,"SELECT count(*)::int AS count FROM public.migration_opening_manifests WHERE batch_id=$1 AND status='committed'",[batchId]);
      return { ok: true as const, palletCount: Number(built[0]?.count ?? 0), assignedQuantity: 0, pendingQuantity: 0 };
    }
    if (manifests.some((manifest) => manifest.status !== "staged" || manifest.isActive !== true || manifest.locationType !== "storage" || manifest.locationVerifiedAt == null))
      return { ok: false as const, error: "Verify every Pallet ID and active storage position before building." };
    const locationIds = manifests.map((manifest) => String(manifest.locationId));
    if (new Set(locationIds).size !== locationIds.length)
      return { ok: false as const, error: "Each physical pallet needs its own exact storage position." };
    for (const manifest of manifests) {
      const occupied = await run(tx,"SELECT id FROM public.pallets WHERE location_id=$1 AND status='active' LIMIT 1 FOR UPDATE",[manifest.locationId]);
      if (occupied.length) return { ok: false as const, error: `Storage position ${String(manifest.label)} is already occupied.` };
    }
    const allCounts = await run(tx,`SELECT c.source_row_id AS "sourceRowId",c.item_id AS "itemId",c.lot_number AS "lotNumber",c.flow_type AS "flowType",c.owner_party_id AS "ownerPartyId",c.source_location_id AS "sourceLocationId",c.book_quantity AS "bookQuantity",c.counted_quantity AS "countedQuantity",c.variance_resolution_note AS "varianceResolutionNote",c.spq_snapshot AS "spqSnapshot",c.count_attested AS "countAttested",i.volume_cbm AS "itemVolumeCbm" FROM public.migration_opening_counts c JOIN public.items i ON i.id=c.item_id WHERE c.batch_id=$1 ORDER BY c.source_row_id FOR UPDATE OF c`,[batchId]);
    const pendingIds = new Set(pendingSourceRows.map((row) => String(row.sourceRowId)));
    const counts = allCounts.filter((row) => pendingIds.has(String(row.sourceRowId)));
    if (!counts.length || counts.some((row) => row.countAttested !== true || row.countedQuantity == null))
      return { ok: false as const, error: "Confirmed physical opening counts are required before pallet build." };
    const contents = await run(tx,`SELECT c.manifest_id AS "manifestId",c.source_row_id AS "sourceRowId",c.quantity,c.spq_snapshot AS "spqSnapshot" FROM public.migration_opening_manifest_contents c JOIN public.migration_opening_manifests m ON m.id=c.manifest_id WHERE m.batch_id=$1 AND m.status='staged' ORDER BY c.manifest_id,c.source_row_id`,[batchId]);
    const countMap = new Map(counts.map((row) => [String(row.sourceRowId),row]));
    const assigned = new Map<string,number>();
    for (const content of contents) {
      const sourceRowId = String(content.sourceRowId);
      const source = countMap.get(sourceRowId);
      if (!source || !Number.isSafeInteger(Number(content.quantity)) || Number(content.quantity) <= 0)
        return { ok: false as const, error: "A pallet line has an invalid source row or quantity." };
      assigned.set(sourceRowId,(assigned.get(sourceRowId) ?? 0) + Number(content.quantity));
    }
    const pending = counts.filter((row) => (assigned.get(String(row.sourceRowId)) ?? 0) > 0 && (assigned.get(String(row.sourceRowId)) ?? 0) !== Number(row.countedQuantity));
    if (pending.length)
      return { ok: false as const, error: "Assign each selected source row's full confirmed quantity. Leave other rows pending or split a row across pallets." };
    if (!contents.length)
      return { ok: false as const, error: "Add item and lot quantities to the physical pallet plan." };
    const pendingQuantity = counts.reduce((sum,row) => sum + Math.max(0,Number(row.countedQuantity) - (assigned.get(String(row.sourceRowId)) ?? 0)),0);
    for (const manifest of manifests) {
      const palletContents = contents.filter((content) => String(content.manifestId) === String(manifest.id));
      if (!palletContents.length) return { ok: false as const, error: "Remove empty pallets from the plan before building." };
      const palletVolume = palletContents.reduce((sum,content) => {
        const source = countMap.get(String(content.sourceRowId));
        const itemVolume = Number(source?.itemVolumeCbm ?? 0);
        return sum + Math.ceil(Number(content.quantity)/Number(content.spqSnapshot))*itemVolume;
      },0);
      if (Number(manifest.maxCbmCapacity) > 0 && palletVolume > Number(manifest.maxCbmCapacity) + 1e-9)
        return { ok: false as const, error: `Pallet at ${String(manifest.label)} exceeds the position's capacity.` };
    }
    const rowDetails = await run(tx,`SELECT r.id AS "sourceRowId",i.code AS "itemCode",i.volume_cbm AS "itemVolumeCbm" FROM public.migration_source_rows r JOIN public.items i ON i.id=(SELECT c.item_id FROM public.migration_opening_counts c WHERE c.source_row_id=r.id) WHERE r.batch_id=$1 AND r.phase='opening_snapshot'`,[batchId]);
    const detailMap = new Map(rowDetails.map((row) => [String(row.sourceRowId),row]));
    for (const manifest of manifests) {
      const palletContents = contents.filter((content) => String(content.manifestId) === String(manifest.id));
      const pallet = (await run(tx,`INSERT INTO public.pallets(pallet_id,item_id,lot_number,lot_id,wrr_item_id,carton_count,location_id,migration_batch_id) VALUES($1,NULL,NULL,NULL,NULL,$2,$3,$4) RETURNING id`,[manifest.issuedPalletId,palletContents.reduce((sum,content) => sum + Math.floor(Number(content.quantity)/Number(content.spqSnapshot)),0),manifest.locationId,batchId]))[0];
      if (!pallet?.id) throw new Error("opening_pallet_insert_failed");
      for (const content of palletContents) {
        const sourceRowId = String(content.sourceRowId);
        const source = countMap.get(sourceRowId)!;
        if (String(source.sourceLocationId) !== String(manifest.locationId))
          return { ok: false as const, error: "Pallet contents must remain at the exact storage position recorded for each opening row." };
        const lot = (await run(tx,"SELECT id FROM public.lots WHERE migration_batch_id=$1 AND migration_source_row_id=$2 AND status='staged' FOR UPDATE",[batchId,sourceRowId]))[0];
        if (!lot?.id) return { ok: false as const, error: "Pending inventory for a pallet line could not be found." };
        const detail = detailMap.get(sourceRowId);
        const cartonCount = Math.floor(Number(content.quantity)/Number(content.spqSnapshot));
        const looseQuantity = Number(content.quantity) % Number(content.spqSnapshot);
        const palletContent = (await run(tx,`INSERT INTO public.pallet_contents(pallet_id,wrr_item_id,migration_batch_id,migration_source_row_id,item_id,lot_id,carton_count,quantity,remaining_carton_count,remaining_quantity,spq_snapshot) VALUES($1,NULL,$2,$3,$4,$5,$6,$7,$6,$7,$8) RETURNING id`,[pallet.id,batchId,sourceRowId,source.itemId,lot.id,cartonCount,content.quantity,content.spqSnapshot]))[0];
        await run(tx,`INSERT INTO public.pallet_location_allocations(pallet_uuid,pallet_content_id,wrr_item_id,migration_batch_id,migration_source_row_id,item_id,item_code,lot_id,lot_number,location_id,carton_count,quantity,loose_quantity,spq_snapshot,unit_cbm,committed_by_user_id) VALUES($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,[pallet.id,palletContent.id,batchId,sourceRowId,source.itemId,detail?.itemCode,lot.id,source.lotNumber,manifest.locationId,cartonCount,content.quantity,looseQuantity,content.spqSnapshot,detail?.itemVolumeCbm,userId]);
        await run(tx,"UPDATE public.lots SET status='available',updated_at=now() WHERE id=$1",[lot.id]);
      }
      await run(tx,"INSERT INTO public.pallet_events(pallet_id,event_type,event_data,actor_user_id) VALUES($1,'opening_migration_committed',$2::jsonb,$3)",[pallet.id,JSON.stringify({ migrationBatchId:batchId,manifestId:manifest.id,locationId:manifest.locationId,sourceRows:palletContents.map((content) => String(content.sourceRowId)) }),userId]);
      await run(tx,"UPDATE public.migration_opening_manifests SET pallet_id=$2,status='committed',updated_at=now() WHERE id=$1",[manifest.id,pallet.id]);
    }
    await run(tx,`INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,audit_module,audit_severity,after_data,correlation_id) VALUES($1,'administrator','migration.opening_pallets_built','migration_batch',$2,'floor_stock','info',$3::jsonb,$4)`,[userId,batchId,JSON.stringify({ palletCount:manifests.length,assignedQuantity:[...assigned.values()].reduce((sum,value) => sum + value,0),pendingQuantity }),crypto.randomUUID()]);
    return { ok: true as const, palletCount:manifests.length, assignedQuantity:[...assigned.values()].reduce((sum,value) => sum + value,0), pendingQuantity };
  });
  if (result.kind === "unauthenticated") return { ok: false, error: "Your session is no longer authenticated." };
  return result.value;
}
