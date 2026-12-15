"use server";
// Location server actions — create, update, deactivate.
//
// Traceability:
//   specs/06-party-and-item-enrollment/requirements.md R3, R6.1, R6.7
//   specs/06-party-and-item-enrollment/design.md §4 (Command boundary),
//     §6a (Location model and workflows)
//   specs/00-steering/tech.md — RBAC from session, never from client params
//
// Key contract points:
//   - locations.manage is Administrator-only; locations.read is global read gate
//   - Label is always server-computed via generateLocationLabel (never client-supplied)
//   - Label uniqueness is re-validated on both create and edit
//   - Stale-edit uses created_at (locations has no updated_at column in approved §01 schema)
//   - No location mutation may enter the offline queue (requirements.md R7.3, design.md §9)

import { eq, and, ne, inArray } from "drizzle-orm";
import { locationEditVersion } from "@/lib/enrollment/location-version";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import {
  parseLocationInput,
  generateLocationLabel,
  parseBulkLocationGeneratorInput,
  expandBulkLocationCandidates,
} from "@/lib/enrollment/location-schema";
import { locations } from "@/lib/db/schema/locations";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";

const defaultRlsDeps: RlsTransactionDeps = {
  getAuthenticatedSession,
  pool: rlsPool,
};

// ---------------------------------------------------------------------------
// Shared result types
// ---------------------------------------------------------------------------

export type ActionCreateLocationResult =
  | { ok: true; data: { id: string; label: string } }
  | { ok: false; error: string }
  | { ok: false; fieldErrors: Record<string, string> };

export type ActionResult =
  | { ok: true }
  | { ok: false; error: string }
  | { ok: false; fieldErrors: Record<string, string> };

export type ActionSimpleResult = { ok: true } | { ok: false; error: string };

// Minimal structural type that both the real Drizzle db instance and test
// stubs satisfy.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DbLike = { [key: string]: (...args: any[]) => any };

// ---------------------------------------------------------------------------
// Authorization helper
// ---------------------------------------------------------------------------
async function checkPermission(
  resolver: RequestAuthorizationResolver,
  capability: string,
): Promise<{ ok: false; error: string } | null> {
  const perm = await requirePermission(resolver, capability);
  if (perm.kind !== "authorized") {
    return { ok: false, error: "Forbidden" };
  }
  return null;
}

// ---------------------------------------------------------------------------
// createLocation
// ---------------------------------------------------------------------------

/**
 * Creates a location. Requires locations.manage (Administrator only).
 * Server computes label from rack/level/position via generateLocationLabel;
 * never accepts a client-supplied label.
 * Validates label uniqueness before insert.
 * Returns { ok: true, data: { id, label } } on success so the caller can
 * display the confirmed server-generated label.
 */
export async function createLocation(
  resolver: RequestAuthorizationResolver,
  input: unknown,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ActionCreateLocationResult> {
  const denied = await checkPermission(resolver, "locations.manage");
  if (denied) return denied;

  // Validate input (parseLocationInput ignores any client-supplied label field)
  const parsed = parseLocationInput(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const err of parsed.errors) {
      fieldErrors[err.field] = err.message;
    }
    return { ok: false, fieldErrors };
  }

  const data = parsed.data;

  // Server-compute the canonical label (design.md §6a Create step 3)
  const label = data.rack && data.level && data.position
    ? generateLocationLabel(data.rack, data.level, data.position)
    : null;

  try {
    const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;

      // Label uniqueness check (design.md §6a Create step 4)
      const existing = await db
        .select({ id: locations.id })
        .from(locations)
        .where(label ? eq(locations.label, label) : eq(locations.id, "00000000-0000-0000-0000-000000000000"));

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if ((existing as any[]).length > 0) {
        return {
          ok: false,
          fieldErrors: { label: "Label already in use" },
        } satisfies ActionCreateLocationResult;
      }

      const [inserted] = await db
        .insert(locations)
        .values({
          zone: data.zone,
          rack: data.rack,
          level: data.level,
          position: data.position,
          label,
          locationType: data.locationType,
          maxCbmCapacity: data.maxCbmCapacity,
          isActive: data.isActive,
        })
        .returning({ id: locations.id, label: locations.label });

      const row = inserted as { id: string; label: string | null };

      return {
        ok: true,
        data: { id: row.id, label: row.label ?? "" },
      } satisfies ActionCreateLocationResult;
    });

    if (rlsResult.kind === "unauthenticated") {
      return { ok: false, error: "Forbidden" };
    }
    return rlsResult.value;
  } catch (error) {
    console.error("Location creation failed", error);
    const code = typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
    if (code === "23505") {
      return { ok: false, fieldErrors: { label: "Label already in use" } };
    }
    if (code === "42501") {
      return {
        ok: false,
        error: "Database access for creating locations is not configured. Ask an administrator to apply the latest database migration.",
      };
    }
    return { ok: false, error: "Location could not be created. Please try again." };
  }
}

// ---------------------------------------------------------------------------
// updateLocation
// ---------------------------------------------------------------------------

/**
 * Updates a location. Requires locations.manage.
 * Stale-edit guard uses created_at (locations has no updated_at column in
 * the approved 01-core-data-model schema).
 * Recomputes and re-validates label uniqueness when rack/level/position change.
 */
export async function updateLocation(
  resolver: RequestAuthorizationResolver,
  id: string,
  input: unknown,
  submittedUpdatedAt: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ActionResult> {
  const denied = await checkPermission(resolver, "locations.manage");
  if (denied) return denied;

  const parsed = parseLocationInput(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const err of parsed.errors) {
      fieldErrors[err.field] = err.message;
    }
    return { ok: false, fieldErrors };
  }

  const data = parsed.data;

  const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;

    // Fetch current row for stale-edit check (uses created_at as version token)
    const [currentRow] = await db
      .select({
        id: locations.id,
        label: locations.label,
        zone: locations.zone,
        rack: locations.rack,
        level: locations.level,
        position: locations.position,
        locationType: locations.locationType,
        maxCbmCapacity: locations.maxCbmCapacity,
        isActive: locations.isActive,
      })
      .from(locations)
      .where(eq(locations.id, id))
      .limit(1)
      .for("update");

    if (!currentRow) {
      return { ok: false, error: "Not found" } satisfies ActionResult;
    }

    const row = currentRow as Parameters<typeof locationEditVersion>[0] & { id: string; label: string | null };
    if (!["storage", "rcv", "hold"].includes(row.zone)) {
      return { ok: false, error: "Edit this location in Warehouse Layout." } satisfies ActionResult;
    }
    if (locationEditVersion(row) !== submittedUpdatedAt) {
      return { ok: false, error: "Conflict" } satisfies ActionResult;
    }

    // Recompute label and re-validate uniqueness, excluding current row's id
    const newLabel = data.rack && data.level && data.position
      ? generateLocationLabel(data.rack, data.level, data.position)
      : null;
    const collision = newLabel
      ? await db
          .select({ id: locations.id })
          .from(locations)
          .where(and(eq(locations.label, newLabel), ne(locations.id, id)))
      : [];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if ((collision as any[]).length > 0) {
      return {
        ok: false,
        fieldErrors: { label: "Label already in use" },
      } satisfies ActionResult;
    }

    const updated = await db
      .update(locations)
      .set({
        zone: data.zone,
        rack: data.rack,
        level: data.level,
        position: data.position,
        label: newLabel,
        locationType: data.locationType,
        maxCbmCapacity: data.maxCbmCapacity,
        isActive: data.isActive,
      })
      .where(eq(locations.id, id))
      .returning({ id: locations.id });

    if (!updated.length) return { ok: false, error: "Not found" } satisfies ActionResult;
    return { ok: true } satisfies ActionResult;
  });

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, error: "Forbidden" };
  }
  return rlsResult.value;
}

// ---------------------------------------------------------------------------
// bulkGenerateLocations
// ---------------------------------------------------------------------------

export type ActionBulkGenerateLocationsResult =
  | {
      ok: true;
      data: {
        created: { id: string; label: string }[];
        skippedDuplicates: string[];
      };
    }
  | { ok: false; error: string }
  | { ok: false; fieldErrors: Record<string, string> };

/**
 * Generates a batch of locations from a naming-convention range (Zone +
 * rack list + level range + position range). Requires locations.manage.
 * Never overwrites or duplicates an existing label — candidates whose label
 * already exists are skipped and reported back, not silently dropped or
 * treated as a hard failure (per page specs.md §8's "duplicate/error
 * reporting" requirement).
 */
export async function bulkGenerateLocations(
  resolver: RequestAuthorizationResolver,
  input: unknown,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ActionBulkGenerateLocationsResult> {
  const denied = await checkPermission(resolver, "locations.manage");
  if (denied) return denied;

  const parsed = parseBulkLocationGeneratorInput(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const err of parsed.errors) {
      fieldErrors[err.field] = err.message;
    }
    return { ok: false, fieldErrors };
  }

  const expanded = expandBulkLocationCandidates(parsed.data);
  if (!expanded.success) {
    const fieldErrors: Record<string, string> = {};
    for (const err of expanded.errors) {
      fieldErrors[err.field] = err.message;
    }
    return { ok: false, fieldErrors };
  }

  const candidates = expanded.candidates;

  const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;

    const existing = await db
      .select({ label: locations.label })
      .from(locations)
      .where(inArray(locations.label, candidates.map((c) => c.label)));

    const existingLabels = new Set(
      (existing as { label: string }[]).map((r) => r.label),
    );

    const toInsert = candidates.filter((c) => !existingLabels.has(c.label));
    const skippedDuplicates = candidates
      .filter((c) => existingLabels.has(c.label))
      .map((c) => c.label);

    if (toInsert.length === 0) {
      return {
        ok: true,
        data: { created: [], skippedDuplicates },
      } satisfies ActionBulkGenerateLocationsResult;
    }

    const inserted = await db
      .insert(locations)
      .values(
        toInsert.map((c) => ({
          zone: c.zone,
          rack: c.rack,
          level: c.level,
          position: c.position,
          label: c.label,
          locationType: c.locationType,
          maxCbmCapacity: c.maxCbmCapacity,
          isActive: c.isActive,
        })),
      )
      .returning({ id: locations.id, label: locations.label });

    return {
      ok: true,
      data: {
        created: inserted as { id: string; label: string }[],
        skippedDuplicates,
      },
    } satisfies ActionBulkGenerateLocationsResult;
  });

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, error: "Forbidden" };
  }
  return rlsResult.value;
}

// ---------------------------------------------------------------------------
// deactivateLocation
// ---------------------------------------------------------------------------

/**
 * Deactivates a location (sets is_active = false). Requires locations.manage.
 * Warn-not-block: succeeds even when locationHasOperationalRecords returns true.
 * Existing lot_location_balances are NOT recomputed or reassigned — deactivation
 * only gates new use of the inactive location in putaway/placement workflows.
 */
export async function deactivateLocation(
  resolver: RequestAuthorizationResolver,
  id: string,
  deps?: {
    locationHasOperationalRecords?: (
      db: DbLike,
      locationId: string,
    ) => Promise<boolean>;
  },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ActionSimpleResult> {
  const denied = await checkPermission(resolver, "locations.manage");
  if (denied) return denied;

  const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;

    // Evaluate impact (warn-not-block — result is intentionally unused here)
    if (deps?.locationHasOperationalRecords) {
      await deps.locationHasOperationalRecords(db, id);
    }

    const updated = await db
      .update(locations)
      .set({ isActive: false })
      .where(eq(locations.id, id))
      .returning({ id: locations.id });

    if (updated.length === 0) return { ok: false, error: "Not found" } satisfies ActionSimpleResult;
    return { ok: true } satisfies ActionSimpleResult;
  });

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, error: "Forbidden" };
  }
  return rlsResult.value;
}
