"use server";

import { sql } from "drizzle-orm";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { revalidateLocationConsumers } from "@/lib/location-map/revalidate-location-consumers";

const rackInput = z.object({
  expectedVersion: z.number().int().positive(),
  id: z.uuid().nullable(),
  code: z.string().trim().regex(/^[a-zA-Z0-9]{1,12}$/),
  name: z.string().trim().min(1).max(100),
  levels: z.number().int().min(1).max(30),
  positions: z.number().int().min(1).max(100),
  x: z.number().finite().min(0),
  y: z.number().finite().min(0),
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
  rotationDegrees: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  verticalPositions: z.boolean(),
  defaultLengthCm: z.number().finite().positive().lt(1000000).nullable(),
  defaultWidthCm: z.number().finite().positive().lt(1000000).nullable(),
  defaultHeightCm: z.number().finite().positive().lt(1000000).nullable(),
  defaultMaxCbm: z.number().finite().positive().lt(1000000).nullable(),
}).superRefine((value, context) => {
  const hasAnyDimension = value.defaultLengthCm !== null || value.defaultWidthCm !== null || value.defaultHeightCm !== null;
  const hasAllDimensions = value.defaultLengthCm !== null && value.defaultWidthCm !== null && value.defaultHeightCm !== null;
  if (hasAnyDimension && !hasAllDimensions) {
    context.addIssue({ code: "custom", message: "Enter all three rack location dimensions, or leave all three blank." });
  }
});

export type RackInput = z.input<typeof rackInput>;
export type SaveRackResult = { ok: true; version: number } | { ok: false; error: string; conflict?: boolean };

export async function saveWarehouseRack(input: RackInput): Promise<SaveRackResult> {
  const parsed = rackInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the rack code, grid size, and map dimensions." };
  const rack = parsed.data;
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ result: { version: number } }>> };
      const rows = await db.execute(sql`
        SELECT public.save_warehouse_rack_configuration(
          ${rack.expectedVersion}, ${rack.id}, ${rack.code}, ${rack.name},
          ${rack.levels}, ${rack.positions}, ${rack.x}, ${rack.y},
          ${rack.width}, ${rack.height}, ${rack.rotationDegrees},
          ${rack.verticalPositions}, ${rack.defaultLengthCm}, ${rack.defaultWidthCm},
          ${rack.defaultHeightCm}, ${rack.defaultMaxCbm}
        ) AS result
      `);
      return rows[0]?.result;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (!result.value) return { ok: false, error: "The rack was not saved. Try again." };
    revalidateLocationConsumers();
    return { ok: true, version: result.value.version };
  } catch (error) {
    const cause = error as { code?: string; cause?: { code?: string } };
    const code = cause.code ?? cause.cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed while you were editing. Review the latest version before saving.", conflict: true };
    if (code === "23505") return { ok: false, error: "That rack code is already in use." };
    if (code === "23P01") return { ok: false, error: "This rack overlaps another rack on the map. Move or resize it before saving." };
    if (code === "23514") return { ok: false, error: "Cells you are removing still contain locations or merge history. Move or split them first." };
    if (code === "42501") return { ok: false, error: "You do not have permission to edit this layout." };
    if (code === "22023") return { ok: false, error: "This rack needs a structural review before its grid can change." };
    console.error("Warehouse rack save failed", error);
    return { ok: false, error: "The rack could not be saved. Try again or contact a supervisor." };
  }
}

const rackLayoutInput = z.object({
  expectedVersion: z.number().int().positive(),
  positions: z.array(z.object({ id: z.uuid(), x: z.number().finite().min(0), y: z.number().finite().min(0) })).min(1).max(100),
}).superRefine((value, context) => {
  if (new Set(value.positions.map((position) => position.id)).size !== value.positions.length) {
    context.addIssue({ code: "custom", message: "Rack positions must be unique." });
  }
});

/** Save every rack position as one versioned layout change. */
export async function saveWarehouseRackLayout(input: z.input<typeof rackLayoutInput>): Promise<SaveRackResult> {
  const parsed = rackLayoutInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the rack positions and try again." };
  const { expectedVersion, positions } = parsed.data;
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ version: number }>> };
      const rows = await db.execute(sql`
        SELECT public.save_warehouse_rack_positions(
          ${expectedVersion}, ${JSON.stringify(positions)}::jsonb
        ) AS version
      `);
      return rows[0]?.version;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (result.value === undefined) return { ok: false, error: "The rack layout was not saved. Try again." };
    revalidatePath("/enrollment");
    return { ok: true, version: result.value };
  } catch (error) {
    const cause = error as { code?: string; cause?: { code?: string } };
    const code = cause.code ?? cause.cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed while you were editing. Review the latest layout before saving.", conflict: true };
    if (code === "23P01") return { ok: false, error: "There is not enough clear space for this arrangement. Move the racks to another area and try again." };
    if (code === "22023") return { ok: false, error: "One or more racks changed. Refresh the layout and try again." };
    if (code === "42501") return { ok: false, error: "You do not have permission to edit this layout." };
    console.error("Warehouse rack layout save failed", error);
    return { ok: false, error: "The rack layout could not be saved. Try again or contact a supervisor." };
  }
}

const linkInput = z.object({
  expectedVersion: z.number().int().positive(),
  cellId: z.uuid(),
  locationId: z.uuid(),
});

/** Link an existing storage location to one empty map cell without changing stock. */
export async function linkExistingLocationToMap(input: z.input<typeof linkInput>): Promise<SaveRackResult> {
  const parsed = linkInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose a location and an empty map cell." };
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ version: number }>> };
      const rows = await db.execute(sql`
        SELECT public.link_existing_location_to_map(
          ${parsed.data.expectedVersion}, ${parsed.data.cellId}, ${parsed.data.locationId}
        ) AS version
      `);
      return rows[0]?.version;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (result.value === undefined) return { ok: false, error: "The map link was not saved. Try again." };
    revalidatePath("/enrollment");
    return { ok: true, version: result.value };
  } catch (error) {
    const cause = error as { code?: string; cause?: { code?: string } };
    const code = cause.code ?? cause.cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed while you were editing. Review the latest version before saving.", conflict: true };
    if (code === "23505") return { ok: false, error: "This location is already on the map." };
    if (code === "22023") return { ok: false, error: "The cell or location is no longer eligible. Refresh the map and choose again." };
    if (code === "42501") return { ok: false, error: "You do not have permission to edit this layout." };
    console.error("Warehouse map link failed", error);
    return { ok: false, error: "The map link could not be saved. Try again or contact a supervisor." };
  }
}

const mergeInput = z.object({
  expectedVersion: z.number().int().positive(),
  cellIds: z.array(z.uuid()).min(2).max(100),
  maxCbm: z.number().finite().positive().lt(1000000),
  lengthCm: z.number().finite().positive().nullable(),
  widthCm: z.number().finite().positive().nullable(),
  heightCm: z.number().finite().positive().nullable(),
});

export async function mergeWarehouseLevels(input: z.input<typeof mergeInput>): Promise<SaveRackResult> {
  const parsed = mergeInput.safeParse(input);
  if (!parsed.success || new Set(parsed.data.cellIds).size !== parsed.data.cellIds.length) {
    return { ok: false, error: "Select distinct adjacent levels and enter a positive capacity." };
  }
  const data = parsed.data;
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ result: { version: number } }>> };
      const rows = await db.execute(sql`
        SELECT public.merge_selected_warehouse_levels(
          ${data.expectedVersion},
          ARRAY[${sql.join(data.cellIds.map((id) => sql`${id}::uuid`), sql`, `)}]::uuid[],
          ${data.maxCbm}, ${data.lengthCm}, ${data.widthCm}, ${data.heightCm}
        ) AS result
      `);
      return rows[0]?.result;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (!result.value) return { ok: false, error: "The merge was not saved. Try again." };
    revalidatePath("/enrollment");
    return { ok: true, version: result.value.version };
  } catch (error) {
    const cause = error as { code?: string; cause?: { code?: string } };
    const code = cause.code ?? cause.cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed. Review the latest version before merging.", conflict: true };
    if (code === "23514") return { ok: false, error: "These locations still have stock, pallets, picks or staged placements. Complete or move them first." };
    if (code === "22023") return { ok: false, error: "Select assigned, adjacent levels within each position of one rack." };
    if (code === "23505") return { ok: false, error: "The merged label is already in use. Refresh the layout and try again." };
    if (code === "42501") return { ok: false, error: "You do not have permission to merge locations." };
    console.error("Warehouse merge failed", error);
    return { ok: false, error: "The merge could not be saved. Try again or contact a supervisor." };
  }
}

export async function splitWarehouseLocation(input: { expectedVersion: number; mergedLocationId: string }): Promise<SaveRackResult> {
  const parsed = z.object({ expectedVersion: z.number().int().positive(), mergedLocationId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose a merged location to split." };
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ version: number }>> };
      const rows = await db.execute(sql`SELECT public.split_warehouse_location(${parsed.data.expectedVersion}, ${parsed.data.mergedLocationId}) AS version`);
      return rows[0]?.version;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (result.value === undefined) return { ok: false, error: "The split was not saved. Try again." };
    revalidatePath("/enrollment");
    return { ok: true, version: result.value };
  } catch (error) {
    const cause = error as { code?: string; cause?: { code?: string } };
    const code = cause.code ?? cause.cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed. Review the latest version before splitting.", conflict: true };
    if (code === "23514") return { ok: false, error: "The merged location still has stock, pallets, picks or staged placements. Complete or move them first." };
    if (code === "22023") return { ok: false, error: "This active merge could not be found. Refresh the layout." };
    if (code === "42501") return { ok: false, error: "You do not have permission to split locations." };
    console.error("Warehouse split failed", error);
    return { ok: false, error: "The split could not be saved. Try again or contact a supervisor." };
  }
}

const capacityInput = z.object({
  expectedVersion: z.number().int().positive(),
  locationId: z.uuid(),
  lengthCm: z.number().finite().positive().nullable(),
  widthCm: z.number().finite().positive().nullable(),
  heightCm: z.number().finite().positive().nullable(),
  manualMaxCbm: z.number().finite().positive().lt(1000000).nullable(),
  restoreDefaults: z.boolean(),
});

const physicalLimitInput = z.object({
  expectedVersion: z.number().int().positive(),
  locationId: z.uuid(),
  maxWeightKg: z.number().finite().positive(),
  maxPalletCount: z.number().int().min(1).max(100),
  maxStackHeightCm: z.number().finite().positive().nullable(),
}).superRefine((value, context) => {
  if ((value.maxPalletCount === 1) !== (value.maxStackHeightCm === null)) {
    context.addIssue({ code: "custom", message: "A shared position needs a stacking height; a single-pallet position must leave it blank." });
  }
});

export async function configureStoragePositionPhysicalLimits(input: z.input<typeof physicalLimitInput>): Promise<SaveRackResult> {
  const parsed = physicalLimitInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Enter a positive weight limit and valid pallet count and stacking height." };
  const data = parsed.data;
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ result: { version: number } }>> };
      const rows = await db.execute(sql`SELECT public.configure_warehouse_storage_position_limits(
        ${data.expectedVersion},${data.locationId},${data.maxWeightKg},${data.maxPalletCount},${data.maxStackHeightCm}
      ) AS result`);
      return rows[0]?.result;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (!result.value) return { ok: false, error: "This Storage position could not be updated. Check your access and its active status." };
    revalidateLocationConsumers();
    return { ok: true, version: result.value.version };
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed. Review it before saving physical limits.", conflict: true };
    if (code === "42501") return { ok: false, error: "You do not have permission to change this position's physical limits." };
    if (code === "23514") return { ok: false, error: "These limits would violate current pallet capacity or physical fit. No changes were saved." };
    console.error("Storage position limits could not be saved", error);
    return { ok: false, error: "The limits could not be saved. Review the position's existing pallets and try again." };
  }
}

export async function configureWarehouseLocationCapacity(input: z.input<typeof capacityInput>): Promise<SaveRackResult> {
  const parsed = capacityInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Enter positive dimensions or a positive manual maximum CBM." };
  const data = parsed.data;
  if (!data.restoreDefaults) {
    const supplied = [data.lengthCm, data.widthCm, data.heightCm].filter((value) => value !== null).length;
    if ((supplied !== 0 && supplied !== 3) || (supplied === 0 && data.manualMaxCbm === null)) {
      return { ok: false, error: "Enter all three dimensions, or enter a manual maximum CBM." };
    }
  }
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ result: { version: number } }>> };
      const rows = await db.execute(sql`
        SELECT public.configure_warehouse_location_capacity(
          ${data.expectedVersion},${data.locationId},${data.lengthCm},${data.widthCm},
          ${data.heightCm},${data.manualMaxCbm},${data.restoreDefaults}
        ) AS result
      `);
      return rows[0]?.result;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (!result.value) return { ok: false, error: "The capacity was not saved. Try again." };
    revalidateLocationConsumers();
    return { ok: true, version: result.value.version };
  } catch (error) {
    const cause = error as { code?: string; cause?: { code?: string } };
    const code = cause.code ?? cause.cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed. Review the latest version before saving capacity.", conflict: true };
    if (code === "22023") return { ok: false, error: "Choose an active storage location and enter valid dimensions or capacity." };
    if (code === "42501") return { ok: false, error: "You do not have permission to change this location's capacity." };
    console.error("Warehouse capacity configuration failed", error);
    return { ok: false, error: "The capacity could not be saved. Try again or contact a supervisor." };
  }
}

export async function setUnassignedWarehouseCellDisabled(input: { expectedVersion: number; cellId: string; disabled: boolean }): Promise<SaveRackResult> {
  const parsed = z.object({ expectedVersion: z.number().int().positive(), cellId: z.uuid(), disabled: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose an empty cell." };
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ version: number }>> };
      const rows = await db.execute(sql`SELECT public.set_unassigned_warehouse_cell_disabled(${parsed.data.expectedVersion},${parsed.data.cellId},${parsed.data.disabled}) AS version`);
      return rows[0]?.version;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (result.value === undefined) return { ok: false, error: "The cell was not updated. Try again." };
    revalidatePath("/enrollment");
    return { ok: true, version: result.value };
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed. Review the latest version before saving.", conflict: true };
    if (code === "22023") return { ok: false, error: "Only an unassigned cell can be disabled or enabled." };
    if (code === "42501") return { ok: false, error: "You do not have permission to edit this layout." };
    console.error("Warehouse cell update failed", error);
    return { ok: false, error: "The cell could not be updated. Try again or contact a supervisor." };
  }
}

export async function archiveEmptyWarehouseRack(input: { expectedVersion: number; rackId: string }): Promise<SaveRackResult> {
  const parsed = z.object({ expectedVersion: z.number().int().positive(), rackId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose an empty rack." };
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ version: number }>> };
      const rows = await db.execute(sql`SELECT public.archive_empty_warehouse_rack(${parsed.data.expectedVersion},${parsed.data.rackId}) AS version`);
      return rows[0]?.version;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (result.value === undefined) return { ok: false, error: "The rack was not archived. Try again." };
    revalidatePath("/enrollment");
    return { ok: true, version: result.value };
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed. Review the latest version before archiving.", conflict: true };
    if (code === "23514") return { ok: false, error: "This rack still has linked locations. Relocate them before archiving." };
    if (code === "22023") return { ok: false, error: "This rack is no longer active. Refresh the layout." };
    if (code === "42501") return { ok: false, error: "You do not have permission to archive this rack." };
    console.error("Warehouse rack archive failed", error);
    return { ok: false, error: "The rack could not be archived. Try again or contact a supervisor." };
  }
}

export async function createWarehouseRackLocation(input: { expectedVersion: number; cellId: string; maxCbm: number | null }): Promise<SaveRackResult & { label?: string }> {
  const parsed = z.object({ expectedVersion: z.number().int().positive(), cellId: z.uuid(), maxCbm: z.number().finite().positive().lt(1000000).nullable() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose an empty cell and enter a positive maximum CBM or configure a rack default." };
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ result: { version: number; label: string } }>> };
      const rows = await db.execute(sql`SELECT public.create_warehouse_rack_location(${parsed.data.expectedVersion},${parsed.data.cellId},${parsed.data.maxCbm}) AS result`);
      return rows[0]?.result;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (!result.value) return { ok: false, error: "The location was not created. Try again." };
    revalidatePath("/enrollment");
    return { ok: true, version: result.value.version, label: result.value.label };
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed. Review the latest version before creating the location.", conflict: true };
    if (code === "23505") return { ok: false, error: "That location label already exists. Choose another cell or link the existing location." };
    if (code === "22023") return { ok: false, error: "Choose an enabled, unassigned cell and enter capacity or configure rack and level defaults." };
    if (code === "42501") return { ok: false, error: "You do not have permission to create this location." };
    console.error("Warehouse rack location create failed", error);
    return { ok: false, error: "The location could not be created. Try again or contact a supervisor." };
  }
}

export async function moveWarehouseLocationOnMap(input: { expectedVersion: number; sourceCellId: string; targetCellId: string }): Promise<SaveRackResult> {
  const parsed = z.object({ expectedVersion: z.number().int().positive(), sourceCellId: z.uuid(), targetCellId: z.uuid() }).safeParse(input);
  if (!parsed.success || parsed.data.sourceCellId === parsed.data.targetCellId) return { ok: false, error: "Choose an assigned cell and a different empty cell." };
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ version: number }>> };
      const rows = await db.execute(sql`SELECT public.move_warehouse_location_on_map(${parsed.data.expectedVersion},${parsed.data.sourceCellId},${parsed.data.targetCellId}) AS version`);
      return rows[0]?.version;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (result.value === undefined) return { ok: false, error: "The map move was not saved. Try again." };
    revalidatePath("/enrollment");
    return { ok: true, version: result.value };
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed. Review the latest version before moving this location.", conflict: true };
    if (code === "22023") return { ok: false, error: "Choose one assigned cell and one enabled empty cell. Merged locations cannot be moved this way." };
    if (code === "42501") return { ok: false, error: "You do not have permission to move this location on the map." };
    console.error("Warehouse map move failed", error);
    return { ok: false, error: "The map move could not be saved. Try again or contact a supervisor." };
  }
}

export async function configureWarehouseRackDefaults(input: { expectedVersion: number; rackId: string; lengthCm: number | null; widthCm: number | null; heightCm: number | null; maxCbm: number | null }): Promise<SaveRackResult> {
  const parsed = z.object({ expectedVersion: z.number().int().positive(), rackId: z.uuid(), lengthCm: z.number().positive().nullable(), widthCm: z.number().positive().nullable(), heightCm: z.number().positive().nullable(), maxCbm: z.number().positive().nullable() }).safeParse(input);
  if (!parsed.success || ((parsed.data.lengthCm === null) !== (parsed.data.widthCm === null)) || ((parsed.data.widthCm === null) !== (parsed.data.heightCm === null)) || (parsed.data.lengthCm === null && parsed.data.maxCbm === null)) return { ok: false, error: "Enter all three default dimensions or a default CBM." };
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ version: number }>> };
      const rows = await db.execute(sql`SELECT public.configure_warehouse_rack_defaults(${parsed.data.expectedVersion},${parsed.data.rackId},${parsed.data.lengthCm},${parsed.data.widthCm},${parsed.data.heightCm},${parsed.data.maxCbm}) AS version`);
      return rows[0]?.version;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (result.value === undefined) return { ok: false, error: "Rack defaults were not saved. Try again." };
    revalidatePath("/enrollment");
    return { ok: true, version: result.value };
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed. Review the latest version before saving defaults.", conflict: true };
    if (code === "42501") return { ok: false, error: "You do not have permission to edit rack defaults." };
    if (code === "22023") return { ok: false, error: "Enter all three positive dimensions or a positive default CBM." };
    console.error("Rack defaults update failed", error);
    return { ok: false, error: "Rack defaults could not be saved. Try again or contact a supervisor." };
  }
}

const bulkCapacityInput = z.object({
  expectedVersion: z.number().int().positive(),
  rackIds: z.array(z.uuid()).min(1).max(100),
  levels: z.array(z.object({ rackId: z.uuid(), level: z.number().int().positive() })).max(3000),
  onlyEmpty: z.boolean(),
  changes: z.object({
    lengthCm: z.number().finite().positive().lt(1000000).optional(),
    widthCm: z.number().finite().positive().lt(1000000).optional(),
    heightCm: z.number().finite().positive().lt(1000000).optional(),
    maxCbm: z.number().finite().positive().lt(1000000).optional(),
    maxWeightKg: z.number().finite().positive().lt(1000000).nullable().optional(),
    maxPalletCount: z.number().int().min(1).max(100).optional(),
    maxStackHeightCm: z.number().finite().positive().lt(1000000).nullable().optional(),
  }).refine((value) => Object.keys(value).length > 0, "Choose at least one capacity field."),
  replaceOverrides: z.boolean(),
  recalculateCbm: z.boolean(),
});

export type BulkCapacitySaveResult = SaveRackResult & { updatedCount?: number; skippedOverrides?: number };

/** Apply selected capacity changes to canonical Storage locations in one DB transaction. */
export async function bulkConfigureWarehouseStoragePositions(input: z.input<typeof bulkCapacityInput>): Promise<BulkCapacitySaveResult> {
  const parsed = bulkCapacityInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the selected rack scope and capacity values." };
  if (parsed.data.recalculateCbm && !(parsed.data.changes.lengthCm && parsed.data.changes.widthCm && parsed.data.changes.heightCm)) {
    return { ok: false, error: "Enter length, width, and height to recalculate CBM." };
  }
  if (parsed.data.changes.maxPalletCount && parsed.data.changes.maxPalletCount > 1 && parsed.data.changes.maxStackHeightCm === undefined) {
    return { ok: false, error: "Enter a stacking height when allowing more than one pallet." };
  }
  const data = parsed.data;
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ result: { version: number; updatedCount: number; skippedOverrides: number } }>> };
      const rows = await db.execute(sql`
        SELECT public.bulk_configure_warehouse_storage_positions(
          ${data.expectedVersion}, ARRAY[${sql.join(data.rackIds.map((id) => sql`${id}::uuid`), sql`, `)}]::uuid[], ${JSON.stringify(data.levels)}::jsonb,
          ${data.onlyEmpty}, ${JSON.stringify(data.changes)}::jsonb, ${data.replaceOverrides}, ${data.recalculateCbm}
        ) AS result
      `);
      return rows[0]?.result;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (!result.value) return { ok: false, error: "No Storage positions were changed. Review the selected scope and try again." };
    revalidateLocationConsumers();
    return { ok: true, version: result.value.version, updatedCount: result.value.updatedCount, skippedOverrides: result.value.skippedOverrides };
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed. Review the latest version before applying capacity.", conflict: true };
    if (code === "42501") return { ok: false, error: "You do not have permission to change Storage capacity." };
    if (code === "22023") return { ok: false, error: "No Storage positions matched the scope, or the values need review. Refresh the layout and try again." };
    if (code === "23514") {
      const constraint = (error as { constraint?: string; cause?: { constraint?: string } }).constraint ?? (error as { cause?: { constraint?: string } }).cause?.constraint;
      if (constraint === "storage_position_cbm_capacity") return { ok: false, error: "An occupied position contains more stock than the proposed capacity. No changes were saved. Increase its dimensions or select only empty positions." };
      if (constraint === "storage_position_unverified") return { ok: false, error: "Some occupied positions need pallet weight or stacking measurements before those limits can change. No changes were saved." };
      return { ok: false, error: "One or more positions would violate current pallet capacity or fit. No changes were saved." };
    }
    console.error("Bulk Storage capacity update failed", error);
    return { ok: false, error: "Storage capacity could not be updated. No changes were saved. Try again or contact a supervisor." };
  }
}

export async function resizeWarehouseRackGrid(input: { expectedVersion: number; rackId: string; levels: number; positions: number }): Promise<SaveRackResult> {
  const parsed = z.object({ expectedVersion: z.number().int().positive(), rackId: z.uuid(), levels: z.number().int().min(1).max(30), positions: z.number().int().min(1).max(100) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Enter between 1 and 30 levels and 1 and 100 positions." };
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ version: number }>> };
      const rows = await db.execute(sql`SELECT public.resize_warehouse_rack_grid(${parsed.data.expectedVersion},${parsed.data.rackId},${parsed.data.levels},${parsed.data.positions}) AS version`);
      return rows[0]?.version;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (result.value === undefined) return { ok: false, error: "The rack grid was not changed. Try again." };
    revalidatePath("/enrollment");
    return { ok: true, version: result.value };
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed. Review it before resizing the rack.", conflict: true };
    if (code === "23514") return { ok: false, error: "Some cells outside the new grid still contain locations or merge history. Move or split them first." };
    if (code === "22023") return { ok: false, error: "Choose an active rack and enter supported level and position counts." };
    if (code === "42501") return { ok: false, error: "You do not have permission to resize this rack." };
    console.error("Warehouse rack resize failed", error);
    return { ok: false, error: "The rack grid could not be resized. Try again or contact a supervisor." };
  }
}

export async function configureWarehouseRackLevelDefaults(input: { expectedVersion: number; rackId: string; level: number; lengthCm: number | null; widthCm: number | null; heightCm: number | null; maxCbm: number | null; restore: boolean }): Promise<SaveRackResult> {
  const parsed = z.object({ expectedVersion: z.number().int().positive(), rackId: z.uuid(), level: z.number().int().positive(), lengthCm: z.number().positive().nullable(), widthCm: z.number().positive().nullable(), heightCm: z.number().positive().nullable(), maxCbm: z.number().positive().nullable(), restore: z.boolean() }).safeParse(input);
  if (!parsed.success || (!parsed.data.restore && ((parsed.data.lengthCm === null) !== (parsed.data.widthCm === null) || (parsed.data.widthCm === null) !== (parsed.data.heightCm === null) || (parsed.data.lengthCm === null && parsed.data.maxCbm === null)))) return { ok: false, error: "Enter all three dimensions or a level CBM default." };
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const db = tx.db as { execute: (query: ReturnType<typeof sql>) => Promise<Array<{ version: number }>> };
      const rows = await db.execute(sql`SELECT public.configure_warehouse_rack_level_defaults(${parsed.data.expectedVersion},${parsed.data.rackId},${parsed.data.level},${parsed.data.lengthCm},${parsed.data.widthCm},${parsed.data.heightCm},${parsed.data.maxCbm},${parsed.data.restore}) AS version`);
      return rows[0]?.version;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (result.value === undefined) return { ok: false, error: "Level defaults were not saved. Try again." };
    revalidatePath("/enrollment"); return { ok: true, version: result.value };
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code === "40001") return { ok: false, error: "The layout changed. Review it before saving level defaults.", conflict: true };
    if (code === "22023") return { ok: false, error: "Choose a valid rack level and enter valid dimensions or capacity." };
    if (code === "42501") return { ok: false, error: "You do not have permission to edit these defaults." };
    console.error("Rack level defaults update failed", error); return { ok: false, error: "Level defaults could not be saved. Try again or contact a supervisor." };
  }
}

export async function saveWarehouseArea(input: { expectedVersion:number; id:string|null; code:string; name:string; areaType:"floor"|"receiving"|"inspection"|"hold"|"staging"|"temporary"|"other"; x:number;y:number;width:number;height:number;locationId:string|null }):Promise<SaveRackResult>{
 const parsed=z.object({expectedVersion:z.number().int().positive(),id:z.uuid().nullable(),code:z.string().trim().regex(/^[A-Za-z0-9_-]{1,20}$/),name:z.string().trim().min(1).max(100),areaType:z.enum(["floor","receiving","inspection","hold","staging","temporary","other"]),x:z.number().finite().min(0),y:z.number().finite().min(0),width:z.number().finite().positive(),height:z.number().finite().positive(),locationId:z.uuid().nullable()}).safeParse(input);
 if(!parsed.success)return {ok:false,error:"Check the area name, type, location, and map dimensions."};
 try{const result=await withRlsTransaction({getAuthenticatedSession,pool:rlsPool},async(tx)=>{const db=tx.db as {execute:(query:ReturnType<typeof sql>)=>Promise<Array<{result:{version:number}}>>};const rows=await db.execute(sql`SELECT public.save_warehouse_area(${parsed.data.expectedVersion},${parsed.data.id},${parsed.data.code},${parsed.data.name},${parsed.data.areaType},${parsed.data.x},${parsed.data.y},${parsed.data.width},${parsed.data.height},${parsed.data.locationId}) AS result`);return rows[0]?.result;});
 if(result.kind==="unauthenticated")return{ok:false,error:"Your session has expired. Sign in and try again."};if(!result.value)return{ok:false,error:"The area was not saved. Try again."};revalidatePath("/enrollment");return{ok:true,version:result.value.version};
 }catch(error){const code=(error as{code?:string;cause?:{code?:string}}).code??(error as{cause?:{code?:string}}).cause?.code;if(code==="40001")return{ok:false,error:"The layout changed. Review the latest version before saving.",conflict:true};if(code==="22023")return{ok:false,error:"That location is unavailable or already placed. Refresh the layout and choose again."};if(code==="23505")return{ok:false,error:"That area code is already in use."};if(code==="23P01")return{ok:false,error:"This area overlaps a rack or another mapped area. Change its map position or size."};if(code==="42501")return{ok:false,error:"You do not have permission to edit warehouse areas."};console.error("Warehouse area save failed",error);return{ok:false,error:"The area could not be saved. Try again or contact a supervisor."};}
}

export async function archiveWarehouseArea(input:{expectedVersion:number;id:string}):Promise<SaveRackResult>{
 const parsed=z.object({expectedVersion:z.number().int().positive(),id:z.uuid()}).safeParse(input);if(!parsed.success)return{ok:false,error:"Choose an area to archive."};
 try{const result=await withRlsTransaction({getAuthenticatedSession,pool:rlsPool},async(tx)=>{const db=tx.db as{execute:(query:ReturnType<typeof sql>)=>Promise<Array<{version:number}>>};const rows=await db.execute(sql`SELECT public.archive_warehouse_area(${parsed.data.expectedVersion},${parsed.data.id}) AS version`);return rows[0]?.version;});if(result.kind==="unauthenticated")return{ok:false,error:"Your session has expired. Sign in and try again."};if(result.value===undefined)return{ok:false,error:"The area was not archived. Try again."};revalidatePath("/enrollment");return{ok:true,version:result.value};}
 catch(error){const code=(error as{code?:string;cause?:{code?:string}}).code??(error as{cause?:{code?:string}}).cause?.code;if(code==="40001")return{ok:false,error:"The layout changed. Review it before archiving this area.",conflict:true};if(code==="23514")return{ok:false,error:"Unlink the location before archiving this area."};if(code==="22023")return{ok:false,error:"This area is no longer active. Refresh the layout."};if(code==="42501")return{ok:false,error:"You do not have permission to archive this area."};console.error("Warehouse area archive failed",error);return{ok:false,error:"The area could not be archived. Try again or contact a supervisor."};}
}

export async function restoreWarehouseLocationLayoutDefaults(input:{expectedVersion:number;locationId:string}):Promise<SaveRackResult>{
 const parsed=z.object({expectedVersion:z.number().int().positive(),locationId:z.uuid()}).safeParse(input);if(!parsed.success)return{ok:false,error:"Choose a mapped storage location."};
 try{const result=await withRlsTransaction({getAuthenticatedSession,pool:rlsPool},async(tx)=>{const db=tx.db as{execute:(query:ReturnType<typeof sql>)=>Promise<Array<{result:{version:number}}>>};const rows=await db.execute(sql`SELECT public.restore_warehouse_location_layout_defaults(${parsed.data.expectedVersion},${parsed.data.locationId}) AS result`);return rows[0]?.result;});if(result.kind==="unauthenticated")return{ok:false,error:"Your session has expired. Sign in and try again."};if(!result.value)return{ok:false,error:"Layout defaults were not applied. Try again."};revalidateLocationConsumers();return{ok:true,version:result.value.version};}
 catch(error){const code=(error as{code?:string;cause?:{code?:string}}).code??(error as{cause?:{code?:string}}).cause?.code;if(code==="40001")return{ok:false,error:"The layout changed. Review it before restoring defaults.",conflict:true};if(code==="22023")return{ok:false,error:"This location is not linked to an active rack, or no usable defaults are configured."};if(code==="42501")return{ok:false,error:"You do not have permission to change this location."};console.error("Restore location defaults failed",error);return{ok:false,error:"Layout defaults could not be applied. Try again or contact a supervisor."};}
}
