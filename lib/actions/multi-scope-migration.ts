"use server";

import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { requirePermission } from "@/lib/rbac/guard";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { db as defaultDb } from "@/lib/db/client";
import {
  parties,
  partyRoles,
  partyFlowRelationships,
} from "@/lib/db/schema/parties";
import { items, itemCategories } from "@/lib/db/schema/items";
import { lots } from "@/lib/db/schema/lots";
import { locations } from "@/lib/db/schema/locations";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import {
  migrationBatches,
  migrationExceptions,
  migrationSheetScopes,
  migrationSourceRows,
} from "@/lib/db/schema/migrations";
import { createClient } from "@/lib/supabase/server";
import { parseMappedWorkbook } from "@/lib/migration/generic-workbook-adapter";
import { detectSheetRole, inspectSheetMatrix } from "@/lib/migration/workbook-structure";
import type {
  MigrationDiscoveryResult,
  MigrationProfileOption,
  StageMigrationInput,
  MigrationScopeSummary,
  MigrationReconciliationSummary,
  MigrationSheetRole,
} from "@/lib/migration/types";
import {
  resolveHistoricalRow,
  type HistoricalRowResolved,
} from "@/lib/migration/historical-row-resolution";
import {
  commitOpeningPallets,
  getOpeningPalletPlan,
} from "@/lib/actions/opening-stock-palletization";
import * as XLSX from "xlsx";

const deps = { getAuthenticatedSession, pool: rlsPool };
class OpeningStockCommitError extends Error {}
type CommitMigrationValue =
  | { ok: true; committedRows: number; evidenceRows: number }
  | { ok: false; error: string };
const bucket = "migration-source-files";
const profileOptions: MigrationProfileOption[] = [
  {
    key: "generic-mapped-v1",
    version: "1",
    label: "Generic mapped workbook",
    supported: true,
  },
  {
    key: "ubot-vmi-v1",
    version: "1",
    label: "UBoT VMI workbook",
    supported: false,
    detectionNote: "The existing UBoT commit flow remains separate.",
  },
];

async function authorized() {
  const resolver = await createPageResolver();
  const [partyPermission, itemPermission, locationPermission] =
    await Promise.all([
      requirePermission(resolver, "parties.manage"),
      requirePermission(resolver, "items.manage"),
      requirePermission(resolver, "locations.manage"),
    ]);
  if (
    partyPermission.kind !== "authorized" ||
    itemPermission.kind !== "authorized" ||
    locationPermission.kind !== "authorized" ||
    !partyPermission.context.activeRoleKeys.includes("administrator")
  )
    return null;
  return partyPermission.context.userId;
}

export async function getMigrationOrganizationOptions(): Promise<
  | { ok: true; organizations: { id: string; name: string }[] }
  | { ok: false; error: string }
> {
  if (!(await authorized()))
    return {
      ok: false,
      error: "You do not have permission to run a data migration.",
    };
  const result = await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as typeof defaultDb;
    return db
      .select({ id: parties.id, name: parties.name })
      .from(parties)
      .where(eq(parties.isActive, true))
      .orderBy(parties.name);
  });
  return result.kind === "ok"
    ? { ok: true, organizations: result.value }
    : { ok: false, error: "Your session is no longer authenticated." };
}

export async function discoverMigrationWorkbook(input: {
  sourcePath: string;
  sourceFileName: string;
}): Promise<
  | { ok: true; discovery: MigrationDiscoveryResult }
  | { ok: false; error: string }
> {
  if (!(await authorized()))
    return {
      ok: false,
      error: "You do not have permission to run a data migration.",
    };
  if (!input.sourcePath || !/\.(xlsx|xls|csv)$/i.test(input.sourceFileName))
    return { ok: false, error: "Choose an Excel or CSV workbook to continue." };
  const supabase = await createClient();
  const downloaded = await supabase.storage
    .from(bucket)
    .download(input.sourcePath);
  if (downloaded.error || !downloaded.data)
    return {
      ok: false,
      error: "The uploaded workbook could not be read. Upload it again.",
    };
  try {
    const buffer = Buffer.from(await downloaded.data.arrayBuffer());
    const workbook = XLSX.read(buffer, {
      type: "buffer",
      cellDates: false,
      raw: true,
    });
    const sheets = workbook.SheetNames.map((name) => {
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(
        workbook.Sheets[name],
        { header: 1, defval: "", raw: true },
      );
      const structure = inspectSheetMatrix(name, matrix);
      return {
        name,
        ...structure,
        detectedRole: detectSheetRole(name, structure.headers),
        detectionNote: structure.rowCount === 0
          ? "No readable header or data rows were found in this sheet. Check the selected sheet or workbook export."
          : structure.mappingSuggestions.length
          ? `Found the header row and suggested ${structure.mappingSuggestions.length} column mapping${structure.mappingSuggestions.length === 1 ? "" : "s"}. Review the suggestions before staging.`
          : "Header row detected. Review the source columns and choose the fields they represent.",
      };
    });
    return {
      ok: true,
      discovery: {
        sourceFileName: input.sourceFileName,
        sourcePath: input.sourcePath,
        profiles: profileOptions,
        sheets,
      },
    };
  } catch {
    return {
      ok: false,
      error:
        "The workbook format could not be read. Check the file and upload it again.",
    };
  }
}

type ActionIssue = {
  severity: "blocking" | "warning";
  code: string;
  message: string;
  sheet?: string;
  row?: number;
};

export async function stageMigration(input: StageMigrationInput): Promise<
  | {
      ok: true;
      batchId: string;
      status: string;
      scopes: MigrationScopeSummary[];
      reconciliation: MigrationReconciliationSummary[];
      exceptions: ActionIssue[];
    }
  | { ok: false; error: string }
> {
  const userId = await authorized();
  if (!userId)
    return {
      ok: false,
      error: "You do not have permission to stage a data migration.",
    };
  if (input.profileKey !== "generic-mapped-v1")
    return {
      ok: false,
      error:
        "This adapter profile is not available in the multi-organization migration flow yet.",
    };
  const supabase = await createClient();
  const downloaded = await supabase.storage
    .from(bucket)
    .download(input.sourcePath);
  if (downloaded.error || !downloaded.data)
    return {
      ok: false,
      error: "The uploaded workbook could not be read. Upload it again.",
    };
  const buffer = Buffer.from(await downloaded.data.arrayBuffer());
  const mapped = parseMappedWorkbook(buffer, {
    profileKey: input.profileKey,
    profileVersion: input.profileVersion,
    scopes: input.scopes,
  });
  if (!mapped.ok) return { ok: false, error: mapped.errors.join(" ") };

  const rowRequirements = (row: (typeof mapped.rows)[number]) => {
    const values = row.normalizedData;
    if (row.profileRole === "master_data") {
      if ("party_name" in values)
        return ["party_code", "party_name", "party_role"].filter(
          (field) => String(values[field] ?? "").trim() === "",
        );
      if ("item_code" in values)
        return [
          ...["item_code", "item_name"].filter((field) => String(values[field] ?? "").trim() === ""),
          ...(Number(values.volume_cbm) > 0 || Number(values.volume_cm3) > 0 || [values.length_cm, values.width_cm, values.height_cm].every((value) => Number(value) > 0) ? [] : ["volume_cbm"]),
        ];
      if ("location" in values) {
        const fields = ["location", "zone", "location_type"];
        if (String(values.location_type ?? "storage").trim() === "storage")
          fields.push("max_cbm_capacity");
        return fields.filter(
          (field) => String(values[field] ?? "").trim() === "",
        );
      }
      return ["party_name, item_code, or location"];
    }
    const required = ["item_code", "quantity", "lot_number", "location"];
    if (row.profileRole !== "opening_snapshot") required.push("movement_date");
    if (row.flowType === "vmi") required.push("owner_party");
    if (
      row.profileRole === "incoming_history" ||
      row.profileRole === "outgoing_history"
    )
      required.push("counterparty");
    return required.filter(
      (field) => String(values[field] ?? "").trim() === "",
    );
  };
  const operationalRoles = new Set([
    "master_data",
    "opening_snapshot",
    "incoming_history",
    "outgoing_history",
  ]);
  const rows = mapped.rows.map((row) => ({
    ...row,
    status:
      row.status === "ready" &&
      operationalRoles.has(row.profileRole) &&
      rowRequirements(row).length === 0
        ? ("ready" as const)
        : ("evidence_only" as const),
  }));
  const batchId = crypto.randomUUID();
  const hash = createHash("sha256").update(buffer).digest("hex");
  const issues: ActionIssue[] = rows.flatMap((row) => [
    ...rowRequirements(row).map((field) => ({
      severity: "warning" as const,
      code: "incomplete_row_evidence",
      message: `Required field '${field}' is blank. The source row is retained as evidence and has no canonical transaction effect.`,
      sheet: row.sheetName,
      row: row.sourceRowNumber,
    })),
  ]);
  const result = await withRlsTransaction(deps, async (tx, session) => {
    const db = tx.db as typeof defaultDb;
    const existing = await db
      .select({ id: migrationBatches.id })
      .from(migrationBatches)
      .where(
        and(
          eq(migrationBatches.sourceFileHash, hash),
          eq(migrationBatches.profileKey, input.profileKey),
        ),
      )
      .limit(1);
    if (existing.length)
      return {
        ok: false as const,
        error:
          "This workbook has already been staged for this profile. Open its existing batch to review it.",
      };
    await db.insert(migrationBatches).values({
      id: batchId,
      profileKey: input.profileKey,
      sourceFileName: input.sourceFileName,
      sourceFileHash: hash,
      sourceFileUrl: input.sourcePath,
      status: "staged",
      uploadedByUserId: session.userId,
    });
    const scopeIds = new Map<string, string>();
    for (const scope of input.scopes) {
      const boundary = scope.boundary;
      const strategy =
        boundary.kind === "evidence_only"
          ? "evidence_only"
          : boundary.kind === "movement_interval"
            ? "replay_interval"
            : "snapshot_then_movements";
      const start =
        boundary.kind === "movement_interval"
          ? boundary.fromDate
          : boundary.kind === "snapshot_cutoff"
            ? boundary.cutoffDate
            : null;
      const end =
        boundary.kind === "movement_interval" ? boundary.throughDate : null;
      const [inserted] = await db
        .insert(migrationSheetScopes)
        .values({
          batchId,
          organizationPartyId: scope.organizationPartyId,
          flowType: scope.flowType,
          profileKey: input.profileKey,
          profileVersion: input.profileVersion,
          profileRole: scope.profileRole,
          sheetNames: scope.sheetNames,
          columnMappings: scope.columnMappings,
          dateBoundaryStrategy: strategy,
          boundaryStartDate: start,
          boundaryEndDate: end,
        })
        .returning({ id: migrationSheetScopes.id });
      for (const name of scope.sheetNames) scopeIds.set(name, inserted.id);
    }
    const insertedRows: Array<{
      id: string;
      sheetName: string;
      sourceRowNumber: number;
    }> = [];
    for (const row of rows) {
      const [inserted] = await db
        .insert(migrationSourceRows)
        .values({
          batchId,
          scopeId: scopeIds.get(row.sheetName),
          sheetName: row.sheetName,
          sourceRowNumber: row.sourceRowNumber,
          rowKey: `${row.sheetName}:${row.sourceRowNumber}`,
          phase: row.profileRole,
          status: row.status,
          rawData: row.sourceData,
          normalizedData: row.normalizedData,
          validationErrors: rowRequirements(row).length
            ? rowRequirements(row)
            : null,
        })
        .returning({
          id: migrationSourceRows.id,
          sheetName: migrationSourceRows.sheetName,
          sourceRowNumber: migrationSourceRows.sourceRowNumber,
        });
      insertedRows.push(inserted);
    }
    if (issues.length)
      await db.insert(migrationExceptions).values(
        issues.map((issue) => ({
          batchId,
          sourceRowId: insertedRows.find(
            (row) =>
              row.sheetName === issue.sheet &&
              row.sourceRowNumber === issue.row,
          )?.id,
          severity: issue.severity,
          code: issue.code,
          message: issue.message,
        })),
      );
    return { ok: true as const };
  });
  if (result.kind === "unauthenticated")
    return { ok: false, error: "Your session is no longer authenticated." };
  if (!result.value.ok) return result.value;
  const stagedReview = await getMigrationReview(batchId);
  if (!stagedReview.ok) return stagedReview;
  return {
    ok: true,
    batchId,
    status: "staged",
    scopes: stagedReview.scopes,
    reconciliation: stagedReview.reconciliation,
    exceptions: issues,
  };
}

export async function getMigrationReview(batchId: string): Promise<
  | {
      ok: true;
      batchId: string;
      status: string;
      scopes: MigrationScopeSummary[];
      reconciliation: MigrationReconciliationSummary[];
      exceptions: ActionIssue[];
      rows: {
        sheetName: string;
        sourceRowNumber: number;
        raw: unknown;
        normalized: unknown;
        status: string;
      }[];
    }
  | { ok: false; error: string }
> {
  if (!(await authorized()))
    return {
      ok: false,
      error: "You do not have permission to view migration review details.",
    };
  const result = await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as typeof defaultDb;
    const [batch] = await db
      .select({ status: migrationBatches.status })
      .from(migrationBatches)
      .where(eq(migrationBatches.id, batchId))
      .limit(1);
    if (!batch) return null;
    const rows = await db
      .select({
        sheetName: migrationSourceRows.sheetName,
        sourceRowNumber: migrationSourceRows.sourceRowNumber,
        raw: migrationSourceRows.rawData,
        normalized: migrationSourceRows.normalizedData,
        status: migrationSourceRows.status,
      })
      .from(migrationSourceRows)
      .where(eq(migrationSourceRows.batchId, batchId))
      .orderBy(
        migrationSourceRows.sheetName,
        migrationSourceRows.sourceRowNumber,
      );
    const scopeRows = await db
      .select({
        id: migrationSheetScopes.id,
        organizationPartyId: migrationSheetScopes.organizationPartyId,
        organizationName: parties.name,
        flowType: migrationSheetScopes.flowType,
        profileKey: migrationSheetScopes.profileKey,
        profileVersion: migrationSheetScopes.profileVersion,
        profileRole: migrationSheetScopes.profileRole,
        sheetNames: migrationSheetScopes.sheetNames,
        strategy: migrationSheetScopes.dateBoundaryStrategy,
        startDate: migrationSheetScopes.boundaryStartDate,
        endDate: migrationSheetScopes.boundaryEndDate,
      })
      .from(migrationSheetScopes)
      .innerJoin(
        parties,
        eq(migrationSheetScopes.organizationPartyId, parties.id),
      )
      .where(eq(migrationSheetScopes.batchId, batchId));
    const exceptions = await db
      .select({
        severity: migrationExceptions.severity,
        code: migrationExceptions.code,
        message: migrationExceptions.message,
        sheet: migrationSourceRows.sheetName,
        row: migrationSourceRows.sourceRowNumber,
      })
      .from(migrationExceptions)
      .leftJoin(
        migrationSourceRows,
        eq(migrationExceptions.sourceRowId, migrationSourceRows.id),
      )
      .where(
        and(
          eq(migrationExceptions.batchId, batchId),
          eq(migrationExceptions.resolutionStatus, "open"),
        ),
      );
    const scopes: MigrationScopeSummary[] = scopeRows.map((scope) => {
      const scopedRows = rows.filter((row) =>
        scope.sheetNames.includes(row.sheetName),
      );
      const boundary =
        scope.strategy === "evidence_only"
          ? { kind: "evidence_only" as const }
          : scope.strategy === "replay_interval"
            ? {
                kind: "movement_interval" as const,
                fromDate: scope.startDate ?? "",
                throughDate: scope.endDate ?? "",
              }
            : {
                kind: "snapshot_cutoff" as const,
                cutoffDate: scope.startDate ?? "",
                historyAfterCutoff: true,
              };
      return {
        scopeId: scope.id,
        organizationPartyId: scope.organizationPartyId,
        organizationName: scope.organizationName,
        flowType: scope.flowType,
        profileKey: scope.profileKey,
        profileVersion: scope.profileVersion,
        sheetNames: scope.sheetNames,
        boundary,
        openingCount:
          scope.profileRole === "opening_snapshot" ? scopedRows.length : 0,
        incomingCount:
          scope.profileRole === "incoming_history" ? scopedRows.length : 0,
        outgoingCount:
          scope.profileRole === "outgoing_history" ? scopedRows.length : 0,
        masterDataCount:
          scope.profileRole === "master_data" ? scopedRows.length : 0,
        evidenceCount: scopedRows.filter(
          (row) => row.status === "evidence_only",
        ).length,
      };
    });
    const reconciliation: MigrationReconciliationSummary[] = scopeRows.map(
      (scope) => {
        const scopedRows = rows.filter((row) =>
          scope.sheetNames.includes(row.sheetName),
        );
        const evidenceOnlyRows = scopedRows.filter(
          (row) => row.status === "evidence_only",
        ).length;
        const unresolvedRows = scopedRows.filter(
          (row) => row.status === "needs_review",
        ).length;
        const quantityFor = (role: string) =>
          scopedRows
            .filter(() => scope.profileRole === role)
            .reduce((sum, row) => {
              const quantity = Number(
                (row.normalized as Record<string, unknown> | null)?.quantity ??
                  0,
              );
              return Number.isSafeInteger(quantity) && quantity > 0
                ? sum + quantity
                : sum;
            }, 0);
        return {
          scopeId: scope.id,
          status: "not_reconciled",
          sourceRows: scopedRows.length,
          stagedRows: scopedRows.length,
          readyRows: scopedRows.filter((row) => row.status === "ready").length,
          evidenceOnlyRows,
          unresolvedRows,
          openingQuantity: quantityFor("opening_snapshot"),
          incomingQuantity: quantityFor("incoming_history"),
          outgoingQuantity: quantityFor("outgoing_history"),
        };
      },
    );
    return {
      batch,
      rows,
      scopes,
      reconciliation,
      exceptions: exceptions.map((issue) => ({
        severity:
          issue.severity === "blocking"
            ? ("blocking" as const)
            : ("warning" as const),
        code: issue.code,
        message: issue.message,
        sheet: issue.sheet ?? undefined,
        row: issue.row ?? undefined,
      })),
    };
  });
  if (result.kind === "unauthenticated")
    return { ok: false, error: "Your session is no longer authenticated." };
  if (!result.value)
    return { ok: false, error: "The migration batch could not be found." };
  return {
    ok: true,
    batchId,
    status: result.value.batch.status,
    scopes: result.value.scopes,
    reconciliation: result.value.reconciliation,
    exceptions: result.value.exceptions,
    rows: result.value.rows,
  };
}

export async function approveMigration(
  batchId: string,
): Promise<{ ok: true; batchId: string } | { ok: false; error: string }> {
  if (!(await authorized()))
    return {
      ok: false,
      error: "You do not have permission to approve a data migration.",
    };
  const review = await getMigrationReview(batchId);
  if (!review.ok) return review;
  if (review.exceptions.some((issue) => issue.severity === "blocking"))
    return {
      ok: false,
      error: "Resolve all blocking migration issues before approval.",
    };
  if (
    review.rows.some(
      (row) => row.status !== "evidence_only" && row.status !== "ready",
    )
  )
    return {
      ok: false,
      error: "Resolve every row with missing required facts before approval.",
    };
  if (review.scopes.some((scope) => scope.openingCount > 0)) {
    const openingPlan = await getOpeningPalletPlan(batchId);
    if (!openingPlan.ok) return openingPlan;
    if (openingPlan.unresolved.length || openingPlan.rows.some((row) =>
      !row.countAttested || row.countedQuantity === null ||
      (row.countedQuantity !== row.bookQuantity && !row.varianceResolutionNote?.trim())
    ))
      return {
        ok: false,
        error:
          "Confirm the physical count for every opening balance and record a reason for each variance before approval. Pallet building can happen after migration.",
      };
  }
  const result = await withRlsTransaction(deps, async (tx, session) => {
    const db = tx.db as typeof defaultDb;
    const [batch] = await db
      .select({ status: migrationBatches.status })
      .from(migrationBatches)
      .where(eq(migrationBatches.id, batchId))
      .limit(1);
    if (!batch || batch.status !== "staged") return false;
    await db
      .update(migrationBatches)
      .set({
        status: "approved",
        approvedByUserId: session.userId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(migrationBatches.id, batchId),
          eq(migrationBatches.status, "staged"),
        ),
      );
    return true;
  });
  if (result.kind === "unauthenticated")
    return { ok: false, error: "Your session is no longer authenticated." };
  return result.value
    ? { ok: true, batchId }
    : {
        ok: false,
        error:
          "Only a staged batch with no unresolved blocking issues can be approved.",
      };
}

export async function commitMigration(
  batchId: string,
): Promise<
  | { ok: true; batchId: string; committedRows: number; evidenceRows: number }
  | { ok: false; error: string }
> {
  if (!(await authorized()))
    return {
      ok: false,
      error: "You do not have permission to commit a data migration.",
    };
  let result:
    { kind: "unauthenticated" } | { kind: "ok"; value: CommitMigrationValue };
  try {
    result = await withRlsTransaction<CommitMigrationValue>(
      deps,
      async (tx, session) => {
        const db = tx.db as typeof defaultDb;
        const [batch] = await db
          .select({ status: migrationBatches.status })
          .from(migrationBatches)
          .where(eq(migrationBatches.id, batchId))
          .limit(1);
        if (!batch)
          return {
            ok: false as const,
            error: "The migration batch could not be found.",
          };
        if (batch.status === "committed")
          return { ok: true as const, committedRows: 0, evidenceRows: 0 };
        if (batch.status !== "approved")
          return {
            ok: false as const,
            error: "Approve the reviewed migration batch before committing it.",
          };
        const rows = await db
          .select({
            id: migrationSourceRows.id,
            scopeId: migrationSourceRows.scopeId,
            sheetName: migrationSourceRows.sheetName,
            sourceRowNumber: migrationSourceRows.sourceRowNumber,
            rowKey: migrationSourceRows.rowKey,
            phase: migrationSourceRows.phase,
            status: migrationSourceRows.status,
            rawData: migrationSourceRows.rawData,
            normalizedData: migrationSourceRows.normalizedData,
          })
          .from(migrationSourceRows)
          .where(eq(migrationSourceRows.batchId, batchId))
          .orderBy(
            migrationSourceRows.sheetName,
            migrationSourceRows.sourceRowNumber,
          );
        const scopeIds = [
          ...new Set(
            rows
              .map((row) => row.scopeId)
              .filter((id): id is string => Boolean(id)),
          ),
        ];
        const scopeRows = scopeIds.length
          ? await db
              .select({
                id: migrationSheetScopes.id,
                flowType: migrationSheetScopes.flowType,
                organizationPartyId: migrationSheetScopes.organizationPartyId,
                profileRole: migrationSheetScopes.profileRole,
                strategy: migrationSheetScopes.dateBoundaryStrategy,
                startDate: migrationSheetScopes.boundaryStartDate,
                endDate: migrationSheetScopes.boundaryEndDate,
              })
              .from(migrationSheetScopes)
              .where(inArray(migrationSheetScopes.id, scopeIds))
          : [];
        const scopeMap = new Map(scopeRows.map((scope) => [scope.id, scope]));
        let openingCommit: Awaited<
          ReturnType<typeof commitOpeningPallets>
        > | null = null;
        const resolvedRows: Array<{
          sourceRowId: string;
          transactionNumber: string;
          sourcePerformerStatus: "unknown" | "not_supplied";
          value: HistoricalRowResolved;
        }> = [];
        const evidenceRows: Array<{
          id: string;
          sheet: string;
          row: number;
          message: string;
        }> = [];
        let masterDataRowsCommitted = 0;
        const commitOrder = [...rows].sort(
          (left, right) =>
            Number(right.phase === "master_data") -
            Number(left.phase === "master_data"),
        );
        for (const row of commitOrder) {
          // Master data must exist before opening balances resolve items, owners,
          // lots, and locations. Commit the physical snapshot at this boundary,
          // before replaying historical movements.
          if (openingCommit === null && row.phase !== "master_data") {
            openingCommit = await commitOpeningPallets(
              tx,
              batchId,
              session.userId,
            );
            if (!openingCommit.ok)
              throw new OpeningStockCommitError(openingCommit.error);
          }
          if (row.status === "evidence_only") continue;
          if (row.status !== "ready" || !row.scopeId) {
            evidenceRows.push({
              id: row.id,
              sheet: row.sheetName,
              row: row.sourceRowNumber,
              message:
                "The row is missing a confirmed scope and remains source evidence.",
            });
            continue;
          }
          const scope = scopeMap.get(row.scopeId);
          if (!scope || scope.profileRole !== row.phase) {
            evidenceRows.push({
              id: row.id,
              sheet: row.sheetName,
              row: row.sourceRowNumber,
              message: "The confirmed sheet scope could not be verified.",
            });
            continue;
          }
          if (scope.profileRole === "master_data") {
            const values = (row.normalizedData ?? {}) as Record<
              string,
              unknown
            >;
            if ("party_name" in values) {
              const code = String(values.party_code ?? "").trim();
              const name = String(values.party_name ?? "").trim();
              const role = String(values.party_role ?? "").trim();
              const validRoles = [
                "supplier",
                "customer",
                "end_customer",
                "internal_supplies",
              ];
              const roleMatchesModel =
                (role === "supplier" && scope.flowType === "trading") ||
                ((role === "customer" || role === "end_customer") &&
                  (scope.flowType === "trading" || scope.flowType === "vmi")) ||
                (role === "internal_supplies" && scope.flowType === "supplies");
              if (
                !code ||
                code.length > 50 ||
                !name ||
                name.length > 255 ||
                !validRoles.includes(role) ||
                !roleMatchesModel
              ) {
                evidenceRows.push({
                  id: row.id,
                  sheet: row.sheetName,
                  row: row.sourceRowNumber,
                  message:
                    "Party master data needs a valid unique code, name, role, and compatible inventory model.",
                });
                continue;
              }
              const partyMatches = await db
                .select({
                  id: parties.id,
                  code: parties.code,
                  name: parties.name,
                })
                .from(parties)
                .where(sql`lower(${parties.code}) = lower(${code})`);
              if (
                partyMatches.length > 1 ||
                (partyMatches[0] &&
                  partyMatches[0].name.trim().toLocaleLowerCase() !==
                    name.toLocaleLowerCase())
              ) {
                evidenceRows.push({
                  id: row.id,
                  sheet: row.sheetName,
                  row: row.sourceRowNumber,
                  message:
                    "The party code matches a different canonical party. Review this source row.",
                });
                continue;
              }
              const partyId = partyMatches[0]?.id;
              let canonicalPartyId = partyId;
              if (!canonicalPartyId) {
                const [inserted] = await db
                  .insert(parties)
                  .values({ code, name, isActive: true })
                  .returning({ id: parties.id });
                if (!inserted)
                  throw new Error(
                    "Party insert returned no canonical party ID.",
                  );
                canonicalPartyId = inserted.id;
              }
              const typedRole = role as
                "supplier" | "customer" | "end_customer" | "internal_supplies";
              await db
                .insert(partyRoles)
                .values({ partyId: canonicalPartyId, role: typedRole })
                .onConflictDoNothing();
              const relationship =
                typedRole === "supplier"
                  ? "trading_supplier"
                  : typedRole === "internal_supplies"
                    ? null
                    : scope.flowType === "vmi"
                      ? "vmi_customer"
                      : "trading_customer";
              if (relationship)
                await db
                  .insert(partyFlowRelationships)
                  .values({
                    partyId: canonicalPartyId,
                    relationship,
                    isActive: true,
                  })
                  .onConflictDoNothing();
              masterDataRowsCommitted += 1;
              continue;
            }
            if ("item_code" in values) {
              const code = String(values.item_code ?? "").trim();
              const name = String(values.item_name ?? "").trim();
              const uom = String(values.uom ?? "piece").trim() || "piece";
              const dimension = (field: string) => String(values[field] ?? "").trim() ? Number(values[field]) : null;
              const lengthCm = dimension("length_cm");
              const widthCm = dimension("width_cm");
              const heightCm = dimension("height_cm");
              const volumeCm3 = dimension("volume_cm3") ?? (lengthCm !== null && widthCm !== null && heightCm !== null ? lengthCm * widthCm * heightCm : null);
              const suppliedVolumeCbm = Number(values.volume_cbm);
              const volumeCbm = suppliedVolumeCbm > 0 ? suppliedVolumeCbm : volumeCm3 === null ? 0 : volumeCm3 / 1_000_000;
              const spq =
                values.spq === undefined || String(values.spq).trim() === ""
                  ? 1
                  : Number(values.spq);
              const boxesPerPallet = dimension("boxes_per_pallet");
              const spqMeter = dimension("spq_meter");
              const categoryName = String(values.category ?? "").trim();
              if (
                !code ||
                code.length > 100 ||
                !name ||
                name.length > 255 ||
                uom.length > 50 ||
                !Number.isFinite(volumeCbm) ||
                volumeCbm <= 0 ||
                !Number.isSafeInteger(spq) ||
                spq <= 0 ||
                [lengthCm, widthCm, heightCm, volumeCm3, boxesPerPallet, spqMeter].some((value) => value !== null && (!Number.isFinite(value) || value <= 0)) ||
                (boxesPerPallet !== null && !Number.isSafeInteger(boxesPerPallet))
              ) {
                evidenceRows.push({
                  id: row.id,
                  sheet: row.sheetName,
                  row: row.sourceRowNumber,
                  message:
                    "Item master data needs a valid item code, name, unit of measure, and positive volume in cubic metres.",
                });
                continue;
              }
              const categoryMatches = categoryName
                ? await db.select({ id: itemCategories.id }).from(itemCategories).where(and(eq(itemCategories.name, categoryName), eq(itemCategories.flowType, scope.flowType))).limit(1)
                : [];
              let categoryId = categoryMatches[0]?.id ?? null;
              const itemMatches = await db
                .select({
                  id: items.id,
                  name: items.name,
                  uom: items.uom,
                  volumeCbm: items.volumeCbm,
                  spq: items.spq,
                  categoryId: items.categoryId,
                  spqMeter: items.spqMeter,
                  lengthCm: items.lengthCm,
                  widthCm: items.widthCm,
                  heightCm: items.heightCm,
                  volumeCm3: items.volumeCm3,
                  boxesPerPallet: items.boxesPerPallet,
                })
                .from(items)
                .where(sql`lower(${items.code}) = lower(${code})`);
              if (
                itemMatches.length > 1 ||
                (itemMatches[0] &&
                  (itemMatches[0].name.trim().toLocaleLowerCase() !==
                    name.toLocaleLowerCase() ||
                    itemMatches[0].uom.trim().toLocaleLowerCase() !==
                      uom.toLocaleLowerCase() ||
                    Number(itemMatches[0].volumeCbm) !== volumeCbm ||
                    Number(itemMatches[0].spq) !== spq ||
                    (categoryName && categoryId !== itemMatches[0].categoryId) ||
                    (spqMeter !== null && Number(itemMatches[0].spqMeter ?? 0) !== spqMeter) ||
                    (lengthCm !== null && Number(itemMatches[0].lengthCm ?? 0) !== lengthCm) ||
                    (widthCm !== null && Number(itemMatches[0].widthCm ?? 0) !== widthCm) ||
                    (heightCm !== null && Number(itemMatches[0].heightCm ?? 0) !== heightCm) ||
                    (volumeCm3 !== null && Number(itemMatches[0].volumeCm3 ?? 0) !== volumeCm3) ||
                    (boxesPerPallet !== null && Number(itemMatches[0].boxesPerPallet ?? 0) !== boxesPerPallet)))
              ) {
                evidenceRows.push({
                  id: row.id,
                  sheet: row.sheetName,
                  row: row.sourceRowNumber,
                  message:
                    "The item code matches a different canonical item, unit, or volume. Review this source row.",
                });
                continue;
              }
              if (!itemMatches.length) {
                const barcodeMatches = await db
                  .select({ id: items.id })
                  .from(items)
                  .where(eq(items.barcode, code))
                  .limit(1);
                if (barcodeMatches.length) {
                  evidenceRows.push({
                    id: row.id,
                    sheet: row.sheetName,
                    row: row.sourceRowNumber,
                    message:
                      "The item code is already used as another item's barcode. Review this source row.",
                  });
                  continue;
                }
                if (categoryName && !categoryId) {
                  const [insertedCategory] = await db.insert(itemCategories).values({ name: categoryName, flowType: scope.flowType }).returning({ id: itemCategories.id });
                  categoryId = insertedCategory?.id ?? null;
                }
                await db.insert(items).values({
                  code,
                  name,
                  barcode: code,
                  uom,
                  itemType: "standard",
                  currency: "USD",
                  spq,
                  volumeCbm: volumeCbm.toFixed(4),
                  ...(categoryId ? { categoryId } : {}),
                  ...(spqMeter !== null ? { spqMeter: spqMeter.toFixed(2) } : {}),
                  ...(lengthCm !== null ? { lengthCm: lengthCm.toFixed(2) } : {}),
                  ...(widthCm !== null ? { widthCm: widthCm.toFixed(2) } : {}),
                  ...(heightCm !== null ? { heightCm: heightCm.toFixed(2) } : {}),
                  ...(volumeCm3 !== null ? { volumeCm3: volumeCm3.toFixed(2) } : {}),
                  ...(boxesPerPallet !== null ? { boxesPerPallet } : {}),
                  isActive: true,
                });
              }
              masterDataRowsCommitted += 1;
              continue;
            }
            if ("location" in values) {
              const label = String(values.location ?? "").trim();
              const zone = String(values.zone ?? "").trim();
              const rack = String(values.rack ?? "").trim() || null;
              const level = String(values.level ?? "").trim() || null;
              const position = String(values.position ?? "").trim() || null;
              const locationType = String(
                values.location_type ?? "storage",
              ).trim();
              const capacity = String(values.max_cbm_capacity ?? "").trim();
              if (
                !label ||
                label.length > 100 ||
                !zone ||
                zone.length > 50 ||
                ![
                  "receiving_bay",
                  "inspection",
                  "storage",
                  "picking",
                  "dispatch",
                ].includes(locationType) ||
                (locationType === "storage" &&
                  (!Number.isFinite(Number(capacity)) || Number(capacity) <= 0))
              ) {
                evidenceRows.push({
                  id: row.id,
                  sheet: row.sheetName,
                  row: row.sourceRowNumber,
                  message:
                    "Location master data needs a valid label, zone, location type, and positive capacity for storage locations.",
                });
                continue;
              }
              const locationMatches = await db
                .select({
                  id: locations.id,
                  zone: locations.zone,
                  rack: locations.rack,
                  level: locations.level,
                  position: locations.position,
                  locationType: locations.locationType,
                })
                .from(locations)
                .where(sql`lower(${locations.label}) = lower(${label})`);
              if (
                locationMatches.length > 1 ||
                (locationMatches[0] &&
                  (locationMatches[0].zone !== zone ||
                    locationMatches[0].rack !== rack ||
                    locationMatches[0].level !== level ||
                    locationMatches[0].position !== position ||
                    locationMatches[0].locationType !== locationType))
              ) {
                evidenceRows.push({
                  id: row.id,
                  sheet: row.sheetName,
                  row: row.sourceRowNumber,
                  message:
                    "The location label matches different canonical location details. Review this source row.",
                });
                continue;
              }
              if (!locationMatches.length)
                await db.insert(locations).values({
                  label,
                  zone,
                  rack,
                  level,
                  position,
                  locationType: locationType as
                    | "receiving_bay"
                    | "inspection"
                    | "storage"
                    | "picking"
                    | "dispatch",
                  maxCbmCapacity: capacity ? Number(capacity).toFixed(4) : null,
                  isActive: true,
                });
              masterDataRowsCommitted += 1;
              continue;
            }
            evidenceRows.push({
              id: row.id,
              sheet: row.sheetName,
              row: row.sourceRowNumber,
              message:
                "Choose an explicit party, item, or location field mapping for this master data sheet.",
            });
            continue;
          }
          if (scope.profileRole === "opening_snapshot") continue;
          if (
            scope.profileRole !== "incoming_history" &&
            scope.profileRole !== "outgoing_history"
          ) {
            evidenceRows.push({
              id: row.id,
              sheet: row.sheetName,
              row: row.sourceRowNumber,
              message: `The ${scope.profileRole} sheet role has no canonical transaction contract.`,
            });
            continue;
          }
          const values = (row.normalizedData ?? {}) as Record<string, unknown>;
          const code = String(values.item_code ?? "").trim();
          const lotNumber = String(values.lot_number ?? "").trim();
          const locationLabel = String(values.location ?? "").trim();
          const ownerName = String(values.owner_party ?? "").trim();
          const counterpartyName = String(values.counterparty ?? "").trim();
          const [itemRows, locationRows, ownerRows] = await Promise.all([
            code
              ? db
                  .select({ id: items.id, code: items.code })
                  .from(items)
                  .where(sql`lower(${items.code}) = lower(${code})`)
              : Promise.resolve([]),
            locationLabel
              ? db
                  .select({ id: locations.id, label: locations.label })
                  .from(locations)
                  .where(
                    sql`lower(${locations.label}) = lower(${locationLabel})`,
                  )
              : Promise.resolve([]),
            ownerName
              ? db
                  .select({ id: parties.id, name: parties.name, code: parties.code })
                  .from(parties)
                  .where(sql`lower(${parties.name}) = lower(${ownerName}) OR lower(${parties.code}) = lower(${ownerName})`)
              : Promise.resolve([]),
          ]);
          const itemId = itemRows.length === 1 ? itemRows[0].id : null;
          const [lotRows, counterpartyRows] = await Promise.all([
            itemId && lotNumber
              ? db
                  .select({
                    id: lots.id,
                    lotNumber: lots.lotNumber,
                    itemId: lots.itemId,
                    flowType: lots.flowType,
                    ownerPartyId: lots.ownerPartyId,
                  })
                  .from(lots)
                  .where(
                    and(
                      eq(lots.itemId, itemId),
                      eq(lots.flowType, scope.flowType),
                      sql`lower(${lots.lotNumber}) = lower(${lotNumber})`,
                    ),
                  )
              : Promise.resolve([]),
            counterpartyName
              ? db
                  .selectDistinct({ id: parties.id, name: parties.name, code: parties.code })
                  .from(parties)
                  .innerJoin(partyRoles, eq(partyRoles.partyId, parties.id))
                  .where(
                    and(
                      sql`(lower(${parties.name}) = lower(${counterpartyName}) OR lower(${parties.code}) = lower(${counterpartyName}))`,
                      scope.profileRole === "incoming_history"
                        ? eq(partyRoles.role, "supplier")
                        : scope.flowType === "supplies"
                          ? eq(partyRoles.role, "internal_supplies")
                          : inArray(partyRoles.role, [
                              "customer",
                              "end_customer",
                            ]),
                    ),
                  )
              : Promise.resolve([]),
          ]);
          const resolved = resolveHistoricalRow(
            {
              profileRole: scope.profileRole as MigrationSheetRole,
              flowType: scope.flowType,
              values,
            },
            {
              items: itemRows.map((value) => ({ id: value.id, value })),
              lots: lotRows.map((value) => ({ id: value.id, value })),
              locations: locationRows.map((value) => ({
                id: value.id,
                value: { label: value.label ?? "" },
              })),
              owners: ownerRows.map((value) => ({ id: value.id, value })),
              counterparties: counterpartyRows.map((value) => ({
                id: value.id,
                value,
              })),
            },
          );
          if (!resolved.ok) {
            evidenceRows.push({
              id: row.id,
              sheet: row.sheetName,
              row: row.sourceRowNumber,
              message: resolved.problems
                .map((problem) => problem.message)
                .join(" "),
            });
            continue;
          }
          const movementDate = resolved.value.movementDate;
          if (
            scope.strategy === "snapshot_then_movements" &&
            scope.startDate &&
            movementDate <= scope.startDate
          ) {
            evidenceRows.push({
              id: row.id,
              sheet: row.sheetName,
              row: row.sourceRowNumber,
              message:
                "This movement is on or before the opening snapshot cutoff and remains evidence to prevent overlap.",
            });
            continue;
          }
          if (
            scope.strategy === "replay_interval" &&
            scope.startDate &&
            scope.endDate &&
            (movementDate < scope.startDate || movementDate > scope.endDate)
          ) {
            evidenceRows.push({
              id: row.id,
              sheet: row.sheetName,
              row: row.sourceRowNumber,
              message:
                "This movement falls outside the confirmed interval and remains evidence.",
            });
            continue;
          }
          const rowKey =
            row.rowKey ?? `${row.sheetName}:${row.sourceRowNumber}`;
          const transactionNumber = `MIG-${createHash("sha256").update(`${batchId}:${row.scopeId}:${rowKey}`).digest("hex").slice(0, 20).toUpperCase()}`;
          const raw = (row.rawData ?? {}) as Record<string, unknown>;
          const sourceHasPerformer = Object.entries(raw).some(
            ([key, value]) =>
              /perform|operator|actor|handled\s*by|user/i.test(key) &&
              String(value ?? "").trim() !== "",
          );
          resolvedRows.push({
            sourceRowId: row.id,
            transactionNumber,
            sourcePerformerStatus: sourceHasPerformer
              ? "unknown"
              : "not_supplied",
            value: resolved.value,
          });
        }
        if (openingCommit === null) {
          openingCommit = await commitOpeningPallets(
            tx,
            batchId,
            session.userId,
          );
          if (!openingCommit.ok)
            throw new OpeningStockCommitError(openingCommit.error);
        }
        for (const resolved of resolvedRows) {
          const value = resolved.value;
          await db.insert(inventoryTransactions).values({
            transactionNumber: resolved.transactionNumber,
            lotId: value.lotId,
            itemId: value.itemId,
            movementType: value.movementType,
            fromLocationId:
              value.movementType === "pick" ? value.locationId : null,
            toLocationId:
              value.movementType === "receiving" ? value.locationId : null,
            qty: value.quantity,
            flowType: value.flowType,
            commercialInvoiceNo: value.movementType === "receiving" ? value.commercialInvoiceNo : null,
            arReferenceNo: value.movementType === "pick" ? value.arReferenceNo : null,
            originType: "historical_import",
            migrationBatchId: batchId,
            migrationSourceRowId: resolved.sourceRowId,
            recordedByUserId: session.userId,
            sourcePerformerStatus: resolved.sourcePerformerStatus,
            counterpartyPartyId: value.counterpartyPartyId,
            affectsCurrentStock: false,
            occurredAt: new Date(`${value.movementDate}T00:00:00.000Z`),
          });
        }
        for (const evidence of evidenceRows) {
          await db
            .update(migrationSourceRows)
            .set({
              status: "evidence_only",
              validationErrors: [evidence.message],
            })
            .where(eq(migrationSourceRows.id, evidence.id));
          await db.insert(migrationExceptions).values({
            batchId,
            sourceRowId: evidence.id,
            severity: "warning",
            code: "retained_as_evidence",
            message: `${evidence.message} (${evidence.sheet} row ${evidence.row})`,
          });
        }
        await db
          .update(migrationSourceRows)
          .set({ status: "committed" })
          .where(
            and(
              eq(migrationSourceRows.batchId, batchId),
              eq(migrationSourceRows.status, "ready"),
            ),
          );
        await db
          .update(migrationBatches)
          .set({
            status: "committed",
            committedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(migrationBatches.id, batchId),
              eq(migrationBatches.status, "approved"),
            ),
          );
        return {
          ok: true as const,
          committedRows:
            resolvedRows.length +
            masterDataRowsCommitted +
            openingCommit.openingRows,
          evidenceRows:
            rows.length -
            resolvedRows.length -
            masterDataRowsCommitted -
            openingCommit.openingRows,
        };
      },
    );
  } catch (error) {
    if (error instanceof OpeningStockCommitError) {
      console.error("Opening stock migration commit failed", error);
      return { ok: false, error: "Opening stock could not be committed. Review the pallet and location details, then try again." };
    }
    throw error;
  }
  if (result.kind === "unauthenticated")
    return { ok: false, error: "Your session is no longer authenticated." };
  if (!result.value.ok) return result.value;
  revalidatePath("/inventory");
  revalidatePath("/master-data/parties");
  revalidatePath("/master-data/locations");
  return {
    ok: true,
    batchId,
    committedRows: result.value.committedRows,
    evidenceRows: result.value.evidenceRows,
  };
}
