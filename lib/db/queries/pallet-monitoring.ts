import { sql } from "drizzle-orm";
import { displayLocationLabel } from "@/lib/location-map/label";
import type { SQLWrapper } from "drizzle-orm";

type DbLike = { execute: (query: string | SQLWrapper) => Promise<unknown> };
type RawRow = Record<string, unknown>;

function rowsOf(result: unknown): RawRow[] {
  if (Array.isArray(result)) return result as RawRow[];
  const value = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(value) ? value as RawRow[] : [];
}

/**
 * Stock-count pallet adjustments are still an unapplied candidate migration in
 * some environments. Keep pallet reads available there, while including the
 * append-only adjustment ledger whenever it has been installed.
 */
async function palletReadCtes(db: DbLike): Promise<{ movementTotals: ReturnType<typeof sql>; countAdjustments: ReturnType<typeof sql> }> {
  const rows = rowsOf(await db.execute(sql`
    SELECT
      to_regclass('public.inbound_pallet_disposition_movements') IS NOT NULL AS has_disposition_movements,
      to_regclass('public.pallet_count_adjustments') IS NOT NULL AS has_count_adjustments
  `));
  const hasDispositions = rows[0]?.has_disposition_movements === true || rows[0]?.has_disposition_movements === "t";
  const hasAdjustments = rows[0]?.has_count_adjustments === true || rows[0]?.has_count_adjustments === "t";
  return {
    movementTotals: hasDispositions
      ? sql`movement_totals AS (
          SELECT pallet_content_id, location_id,
            sum(cartons_removed)::int AS cartons_removed,
            sum(quantity_removed)::int AS quantity_removed
          FROM (
            SELECT pallet_content_id, location_id, cartons_removed, quantity_removed
            FROM public.pallet_allocation_movements
            UNION ALL
            SELECT source_pallet_content_id, source_location_id, carton_count, quantity
            FROM public.inbound_pallet_disposition_movements
          ) all_movements
          GROUP BY pallet_content_id, location_id
        )`
      : sql`movement_totals AS (
          SELECT pallet_content_id, location_id,
            sum(cartons_removed)::int AS cartons_removed,
            sum(quantity_removed)::int AS quantity_removed
          FROM public.pallet_allocation_movements
          GROUP BY pallet_content_id, location_id
        )`,
    countAdjustments: hasAdjustments
      ? sql`count_adjustments AS (
        SELECT pallet_location_allocation_id, sum(cartons_delta)::int AS cartons_delta,
          sum(quantity_delta)::int AS quantity_delta
        FROM public.pallet_count_adjustments GROUP BY pallet_location_allocation_id
      )`
      : sql`count_adjustments AS (
        SELECT NULL::uuid AS pallet_location_allocation_id,
          0::int AS cartons_delta, 0::int AS quantity_delta
        WHERE false
      )`,
  };
}

export type PalletMonitorRow = {
  id: string;
  palletId: string;
  handlingUnitType: "pallet" | "tote";
  status: string;
  organizationName: string | null;
  wrrNumber: string | null;
  receivedAt: Date;
  originalCartons: number;
  onHandCartons: number;
  availableCartons: number;
  reservedCartons: number;
  dispatchedCartons: number;
  currentLocations: Array<{ id: string; label: string | null; cartons: number }>;
  locationAllocations: Array<{ itemId: string; itemCode: string; lotId: string; lotNumber: string; locationId: string; label: string | null; cartons: number }>;
  contents: Array<{ itemId: string; itemCode: string; itemName: string; lotId: string; lotNumber: string; expiryDate: string | null; cartons: number }>;
};

export type PalletMonitorFilter = "all" | "with-stock" | "split" | "reserved" | "inspection" | "available" | "partially-dispatched" | "dispatched" | "no-stock" | "fully-reserved" | "unavailable";
export type PalletMonitorSort = "received-desc" | "received-asc" | "pallet-asc" | "pallet-desc" | "cartons-desc" | "cartons-asc";
export type PalletMonitorResult = {
  rows: PalletMonitorRow[];
  total: number;
  summary: { originalPallets: number; cartonsOnHand: number; occupiedLocations: number; splitPallets: number; reservedPallets: number };
};

function parseJson<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed as T[] : [];
    } catch {
      return [];
    }
  }
  return [];
}

export type StockPalletTrace = {
  palletId: string;
  cartonCount: number;
  available: number;
  reserved: number;
  locations: Array<{ id: string; label: string | null; cartons: number }>;
};

/** Original receiving pallet identity nested under the item's lot in Stock View. */
export async function listStockPalletTraceability(db: DbLike): Promise<Record<string, StockPalletTrace[]>> {
  const palletCtes = await palletReadCtes(db);
  const result = rowsOf(await db.execute(sql`
    WITH ${palletCtes.movementTotals}, ${palletCtes.countAdjustments}, reservation_totals AS (
      SELECT pallet_content_id, source_location_id AS location_id,
        sum(cartons_reserved)::int AS cartons_reserved
      FROM public.pallet_pick_allocations
      WHERE status IN ('reserved','picked','short')
      GROUP BY pallet_content_id, source_location_id
    ), allocation_rows AS (
      SELECT pla.pallet_uuid, pla.pallet_content_id, pla.lot_id, pla.location_id,
        GREATEST(pla.carton_count - COALESCE(mt.cartons_removed, 0) + COALESCE(ca.cartons_delta, 0), 0)::int AS cartons,
        LEAST(
          GREATEST(pla.carton_count - COALESCE(mt.cartons_removed, 0) + COALESCE(ca.cartons_delta, 0), 0),
          COALESCE(rt.cartons_reserved, 0)
        )::int AS reserved
      FROM public.pallet_location_allocations pla
      JOIN public.pallets p ON p.id = pla.pallet_uuid
        AND p.status = 'active' AND p.handling_unit_type = 'pallet'
      LEFT JOIN movement_totals mt
        ON mt.pallet_content_id = pla.pallet_content_id AND mt.location_id = pla.location_id
      LEFT JOIN count_adjustments ca ON ca.pallet_location_allocation_id = pla.id
      LEFT JOIN reservation_totals rt
        ON rt.pallet_content_id = pla.pallet_content_id AND rt.location_id = pla.location_id
    ), allocation_locations AS (
      SELECT ar.pallet_uuid, ar.lot_id, l.id AS location_id, l.label,
        sum(ar.cartons)::int AS cartons,
        sum(ar.cartons - ar.reserved)::int AS available,
        sum(ar.reserved)::int AS reserved
      FROM allocation_rows ar
      JOIN public.locations l ON l.id = ar.location_id
      WHERE ar.cartons > 0
      GROUP BY ar.pallet_uuid, ar.lot_id, l.id, l.label
    ), allocation_trace AS (
      SELECT p.id AS pallet_uuid, p.pallet_id, al.lot_id,
        sum(al.cartons)::int AS cartons,
        sum(al.available)::int AS available,
        sum(al.reserved)::int AS reserved,
        jsonb_agg(jsonb_build_object('id', al.location_id, 'label', al.label,
          'cartons', al.cartons) ORDER BY al.label) AS locations
      FROM allocation_locations al
      JOIN public.pallets p ON p.id = al.pallet_uuid
      GROUP BY p.id, p.pallet_id, al.lot_id
    ), location_units AS (
      SELECT iu.pallet_ref, iu.lot_id, l.id AS location_id, l.label,
        count(*) FILTER (WHERE iu.status IN ('available','reserved','selected','quarantined'))::int AS cartons,
        count(*) FILTER (WHERE iu.status='available')::int AS available,
        count(*) FILTER (WHERE iu.status IN ('reserved','selected'))::int AS reserved
      FROM public.inventory_units iu
      JOIN public.pallets p ON p.id = iu.pallet_ref
        AND p.handling_unit_type = 'pallet' AND p.status = 'active'
      JOIN public.locations l ON l.id=iu.location_id
      WHERE iu.pallet_ref IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM public.pallet_location_allocations pla
          WHERE pla.pallet_uuid = iu.pallet_ref AND pla.lot_id = iu.lot_id
        )
      GROUP BY iu.pallet_ref, iu.lot_id, l.id, l.label
      HAVING count(*) FILTER (WHERE iu.status IN ('available','reserved','selected','quarantined')) > 0
    ), unit_trace AS (
      SELECT p.id AS pallet_uuid, p.pallet_id, lu.lot_id,
        sum(lu.cartons)::int AS cartons,
        sum(lu.available)::int AS available,
        sum(lu.reserved)::int AS reserved,
        jsonb_agg(jsonb_build_object('id',lu.location_id,'label',lu.label,
          'cartons',lu.cartons) ORDER BY lu.label) AS locations
      FROM public.pallets p
      JOIN location_units lu ON lu.pallet_ref=p.id
      WHERE p.handling_unit_type='pallet' AND p.status='active'
      GROUP BY p.id,p.pallet_id,lu.lot_id
    )
    SELECT lot_id,pallet_id,cartons,available,reserved,locations
    FROM allocation_trace
    UNION ALL
    SELECT lot_id,pallet_id,cartons,available,reserved,locations
    FROM unit_trace
    ORDER BY pallet_id
  `));
  const output: Record<string, StockPalletTrace[]> = {};
  for (const row of result) {
    const lotId = String(row.lot_id);
    (output[lotId] ??= []).push({
      palletId: String(row.pallet_id),
      cartonCount: Number(row.cartons ?? 0),
      available: Number(row.available ?? 0),
      reserved: Number(row.reserved ?? 0),
      locations: parseJson<{ id: string; label: string | null; cartons: number }>(row.locations),
    });
  }
  return output;
}

function toPalletRow(row: RawRow): PalletMonitorRow {
  return {
    id: String(row.id),
    palletId: String(row.pallet_id),
    handlingUnitType: row.handling_unit_type === "tote" ? "tote" : "pallet",
    status: String(row.status),
    organizationName: typeof row.organization_name === "string" ? row.organization_name : null,
    wrrNumber: typeof row.wrr_number === "string" ? row.wrr_number : null,
    receivedAt: row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at)),
    originalCartons: Number(row.original_cartons ?? 0),
    onHandCartons: Number(row.on_hand_cartons ?? row.on_hand ?? 0),
    availableCartons: Number(row.available_cartons ?? row.available ?? 0),
    reservedCartons: Number(row.reserved_cartons ?? row.reserved ?? 0),
    dispatchedCartons: Number(row.dispatched_cartons ?? 0),
    currentLocations: parseJson(row.current_locations),
    locationAllocations: parseJson(row.location_allocations),
    contents: parseJson(row.contents),
  };
}

export async function listPalletMonitoring(
  db: DbLike,
  opts: { search?: string | null; limit?: number; offset?: number; filter?: PalletMonitorFilter; sort?: PalletMonitorSort; originalPalletsOnly?: boolean } = {},
): Promise<PalletMonitorResult> {
  const search = opts.search?.trim() || null;
  const limit = Math.min(100, Math.max(1, opts.limit ?? 25));
  const offset = Math.max(0, opts.offset ?? 0);
  const filter = opts.filter ?? "all";
  const sort = opts.sort ?? "received-desc";
  const palletCtes = await palletReadCtes(db);
  const raw = rowsOf(await db.execute(sql`
    WITH ${palletCtes.movementTotals}, ${palletCtes.countAdjustments}, reservation_totals AS (
      SELECT pallet_content_id, source_location_id AS location_id,
        sum(cartons_reserved)::int AS cartons_reserved,
        sum(quantity_reserved)::int AS quantity_reserved
      FROM public.pallet_pick_allocations
      WHERE status IN ('reserved','picked','short')
      GROUP BY pallet_content_id, source_location_id
    ), allocation_rows AS (
      SELECT pla.pallet_uuid, pla.pallet_content_id, pla.location_id,
        pla.item_id, pla.lot_id, pla.spq_snapshot,
        GREATEST(pla.carton_count - COALESCE(mt.cartons_removed, 0) + COALESCE(ca.cartons_delta,0), 0)::int AS on_hand_cartons,
        GREATEST(pla.quantity - COALESCE(mt.quantity_removed, 0) + COALESCE(ca.quantity_delta,0), 0)::int AS on_hand_quantity,
        LEAST(GREATEST(pla.carton_count - COALESCE(mt.cartons_removed, 0) + COALESCE(ca.cartons_delta,0), 0),
          COALESCE(rt.cartons_reserved, 0))::int AS reserved_cartons,
        LEAST(GREATEST(pla.quantity - COALESCE(mt.quantity_removed, 0) + COALESCE(ca.quantity_delta,0), 0),
          COALESCE(rt.quantity_reserved, 0))::int AS reserved_quantity
      FROM public.pallet_location_allocations pla
      JOIN public.pallets p ON p.id = pla.pallet_uuid AND p.status = 'active'
      LEFT JOIN movement_totals mt ON mt.pallet_content_id = pla.pallet_content_id AND mt.location_id = pla.location_id
      LEFT JOIN count_adjustments ca ON ca.pallet_location_allocation_id = pla.id
      LEFT JOIN reservation_totals rt ON rt.pallet_content_id = pla.pallet_content_id AND rt.location_id = pla.location_id
    ), allocation_summary AS (
      SELECT pallet_uuid,
        sum(on_hand_cartons)::int AS on_hand,
        sum(on_hand_cartons - reserved_cartons)::int AS available,
        sum(reserved_cartons)::int AS reserved
      FROM allocation_rows GROUP BY pallet_uuid
    ), allocation_location_rows AS (
      SELECT ar.pallet_uuid, l.id AS location_id, l.label,
        sum(ar.on_hand_cartons)::int AS cartons
      FROM allocation_rows ar JOIN public.locations l ON l.id = ar.location_id
      WHERE ar.on_hand_cartons > 0
      GROUP BY ar.pallet_uuid, l.id, l.label
    ), allocation_location_summary AS (
      SELECT pallet_uuid,
        jsonb_agg(jsonb_build_object('id', location_id, 'label', label, 'cartons', cartons) ORDER BY label) AS locations
      FROM allocation_location_rows GROUP BY pallet_uuid
    ), allocation_content_rows AS (
      SELECT ar.pallet_uuid, i.id AS item_id, i.code AS item_code, i.name AS item_name,
        lt.id AS lot_id, lt.lot_number, lt.expiry_date,
        sum(ar.on_hand_cartons)::int AS cartons
      FROM allocation_rows ar
      JOIN public.items i ON i.id = ar.item_id
      JOIN public.lots lt ON lt.id = ar.lot_id
      WHERE ar.on_hand_cartons > 0
      GROUP BY ar.pallet_uuid, i.id, i.code, i.name, lt.id, lt.lot_number, lt.expiry_date
    ), allocation_content_summary AS (
      SELECT pallet_uuid,
        jsonb_agg(jsonb_build_object(
          'itemId', item_id, 'itemCode', item_code, 'itemName', item_name,
          'lotId', lot_id, 'lotNumber', lot_number, 'expiryDate', expiry_date, 'cartons', cartons
        ) ORDER BY item_code, lot_number) AS contents
      FROM allocation_content_rows GROUP BY pallet_uuid
    ), allocation_detail_rows AS (
      SELECT ar.pallet_uuid, i.id AS item_id, i.code AS item_code,
        lt.id AS lot_id, lt.lot_number, l.id AS location_id, l.label,
        sum(ar.on_hand_cartons)::int AS cartons
      FROM allocation_rows ar
      JOIN public.items i ON i.id = ar.item_id
      JOIN public.lots lt ON lt.id = ar.lot_id
      JOIN public.locations l ON l.id = ar.location_id
      WHERE ar.on_hand_cartons > 0
      GROUP BY ar.pallet_uuid, i.id, i.code, lt.id, lt.lot_number, l.id, l.label
    ), allocation_detail_summary AS (
      SELECT pallet_uuid,
        jsonb_agg(jsonb_build_object(
          'itemId', item_id, 'itemCode', item_code,
          'lotId', lot_id, 'lotNumber', lot_number,
          'locationId', location_id, 'label', label, 'cartons', cartons
        ) ORDER BY item_code, lot_number, label) AS details
      FROM allocation_detail_rows GROUP BY pallet_uuid
    ),
    location_rows AS (
      SELECT current_handling_unit_ref, l.id AS location_id, l.label, count(*)::int AS cartons
      FROM public.inventory_units iu
      JOIN public.locations l ON l.id = iu.location_id
      WHERE iu.current_handling_unit_ref IS NOT NULL
        AND iu.status IN ('available','reserved','selected','quarantined')
      GROUP BY current_handling_unit_ref, l.id, l.label
    ), location_summary AS (
      SELECT current_handling_unit_ref,
        jsonb_agg(jsonb_build_object('id', location_id, 'label', label, 'cartons', cartons)
          ORDER BY label) AS locations
      FROM location_rows GROUP BY current_handling_unit_ref
    ), content_rows AS (
      SELECT iu.current_handling_unit_ref, i.id AS item_id, i.code AS item_code,
        i.name AS item_name, lt.id AS lot_id, lt.lot_number, lt.expiry_date, count(*)::int AS cartons
      FROM public.inventory_units iu
      JOIN public.lots lt ON lt.id = iu.lot_id
      JOIN public.items i ON i.id = lt.item_id
      JOIN public.pallets current_unit ON current_unit.id = iu.current_handling_unit_ref
      WHERE iu.current_handling_unit_ref IS NOT NULL
        AND (
          iu.status IN ('available','reserved','selected','quarantined')
          OR (iu.status = 'dispatched' AND current_unit.handling_unit_type = 'tote')
        )
      GROUP BY iu.current_handling_unit_ref, i.id, i.code, i.name, lt.id, lt.lot_number, lt.expiry_date
    ), content_summary AS (
      SELECT current_handling_unit_ref,
        jsonb_agg(jsonb_build_object(
          'itemId', item_id, 'itemCode', item_code, 'itemName', item_name,
          'lotId', lot_id, 'lotNumber', lot_number, 'expiryDate', expiry_date, 'cartons', cartons
        ) ORDER BY item_code, lot_number) AS contents
      FROM content_rows GROUP BY current_handling_unit_ref
    ), unit_summary AS (
      SELECT iu.current_handling_unit_ref AS handling_unit_id,
        count(*) FILTER (WHERE iu.status IN ('available','reserved','selected','quarantined'))::int AS on_hand,
        count(*) FILTER (WHERE iu.status = 'available')::int AS available,
        count(*) FILTER (WHERE iu.status IN ('reserved','selected'))::int AS reserved,
        COALESCE(locations.locations, '[]'::jsonb) AS locations,
        COALESCE(contents.contents, '[]'::jsonb) AS contents
      FROM public.inventory_units iu
      LEFT JOIN location_summary locations ON locations.current_handling_unit_ref = iu.current_handling_unit_ref
      LEFT JOIN content_summary contents ON contents.current_handling_unit_ref = iu.current_handling_unit_ref
      WHERE iu.current_handling_unit_ref IS NOT NULL
      GROUP BY iu.current_handling_unit_ref, locations.locations, contents.contents
    ), original_summary AS (
      SELECT pallet_ref,
        count(*) FILTER (WHERE status IN ('available','reserved','selected','quarantined'))::int AS on_hand,
        count(*) FILTER (WHERE status = 'available')::int AS available,
        count(*) FILTER (WHERE status IN ('reserved','selected'))::int AS reserved
      FROM public.inventory_units
      WHERE pallet_ref IS NOT NULL
      GROUP BY pallet_ref
    ), original_location_rows AS (
      SELECT iu.pallet_ref, l.id AS location_id, l.label, count(*)::int AS cartons
      FROM public.inventory_units iu
      JOIN public.locations l ON l.id = iu.location_id
      WHERE iu.pallet_ref IS NOT NULL
        AND iu.status IN ('available','reserved','selected','quarantined')
      GROUP BY iu.pallet_ref, l.id, l.label
    ), original_location_summary AS (
      SELECT pallet_ref,
        jsonb_agg(jsonb_build_object('id', location_id, 'label', label, 'cartons', cartons)
          ORDER BY label) AS locations
      FROM original_location_rows GROUP BY pallet_ref
    ), original_content_rows AS (
      SELECT iu.pallet_ref, i.id AS item_id, i.code AS item_code,
        i.name AS item_name, lt.id AS lot_id, lt.lot_number, lt.expiry_date,
        count(*)::int AS cartons
      FROM public.inventory_units iu
      JOIN public.lots lt ON lt.id = iu.lot_id
      JOIN public.items i ON i.id = lt.item_id
      WHERE iu.pallet_ref IS NOT NULL
        AND iu.status IN ('available','reserved','selected','quarantined')
      GROUP BY iu.pallet_ref, i.id, i.code, i.name, lt.id, lt.lot_number, lt.expiry_date
    ), original_content_summary AS (
      SELECT pallet_ref,
        jsonb_agg(jsonb_build_object(
          'itemId', item_id, 'itemCode', item_code, 'itemName', item_name,
          'lotId', lot_id, 'lotNumber', lot_number, 'expiryDate', expiry_date, 'cartons', cartons
        ) ORDER BY item_code, lot_number) AS contents
      FROM original_content_rows GROUP BY pallet_ref
    ), original_detail_rows AS (
      SELECT iu.pallet_ref, i.id AS item_id, i.code AS item_code,
        lt.id AS lot_id, lt.lot_number, l.id AS location_id, l.label,
        count(*)::int AS cartons
      FROM public.inventory_units iu
      JOIN public.lots lt ON lt.id = iu.lot_id
      JOIN public.items i ON i.id = lt.item_id
      JOIN public.locations l ON l.id = iu.location_id
      WHERE iu.pallet_ref IS NOT NULL
        AND iu.status IN ('available','reserved','selected','quarantined')
      GROUP BY iu.pallet_ref, i.id, i.code, lt.id, lt.lot_number, l.id, l.label
    ), original_detail_summary AS (
      SELECT pallet_ref,
        jsonb_agg(jsonb_build_object(
          'itemId', item_id, 'itemCode', item_code,
          'lotId', lot_id, 'lotNumber', lot_number,
          'locationId', location_id, 'label', label, 'cartons', cartons
        ) ORDER BY item_code, lot_number, label) AS details
      FROM original_detail_rows GROUP BY pallet_ref
    ), current_detail_rows AS (
      SELECT iu.current_handling_unit_ref AS handling_unit_id, i.id AS item_id,
        i.code AS item_code, lt.id AS lot_id, lt.lot_number,
        l.id AS location_id, l.label, count(*)::int AS cartons
      FROM public.inventory_units iu
      JOIN public.lots lt ON lt.id = iu.lot_id
      JOIN public.items i ON i.id = lt.item_id
      JOIN public.locations l ON l.id = iu.location_id
      WHERE iu.current_handling_unit_ref IS NOT NULL
        AND iu.status IN ('available','reserved','selected','quarantined')
      GROUP BY iu.current_handling_unit_ref, i.id, i.code, lt.id, lt.lot_number, l.id, l.label
    ), current_detail_summary AS (
      SELECT handling_unit_id,
        jsonb_agg(jsonb_build_object(
          'itemId', item_id, 'itemCode', item_code,
          'lotId', lot_id, 'lotNumber', lot_number,
          'locationId', location_id, 'label', label, 'cartons', cartons
        ) ORDER BY item_code, lot_number, label) AS details
      FROM current_detail_rows GROUP BY handling_unit_id
    ), legacy_rows AS (
      SELECT p.id AS pallet_uuid, item.id AS item_id, item.code AS item_code,
        item.name AS item_name, lot.id AS lot_id, lot.lot_number, lot.expiry_date,
        p.location_id, location.label AS location_label,
        COALESCE(pc.carton_count, p.carton_count)::int AS cartons
      FROM public.pallets p
      LEFT JOIN public.pallet_contents pc ON pc.pallet_id = p.id
      JOIN public.items item ON item.id = COALESCE(pc.item_id, p.item_id)
      JOIN public.lots lot ON lot.id = COALESCE(pc.lot_id, p.lot_id)
      JOIN public.locations location ON location.id = p.location_id
      WHERE p.handling_unit_type = 'pallet'
        AND p.status = 'active'
        AND p.location_id IS NOT NULL
    ), legacy_summary AS (
      SELECT pallet_uuid, sum(cartons)::int AS on_hand,
        sum(cartons)::int AS available, 0::int AS reserved
      FROM legacy_rows GROUP BY pallet_uuid
    ), legacy_location_summary AS (
      SELECT pallet_uuid,
        jsonb_agg(jsonb_build_object('id', location_id, 'label', location_label,
          'cartons', cartons) ORDER BY location_label) AS locations
      FROM legacy_rows GROUP BY pallet_uuid
    ), legacy_content_summary AS (
      SELECT pallet_uuid,
        jsonb_agg(jsonb_build_object(
          'itemId', item_id, 'itemCode', item_code, 'itemName', item_name,
          'lotId', lot_id, 'lotNumber', lot_number, 'expiryDate', expiry_date,
          'cartons', cartons
        ) ORDER BY item_code, lot_number) AS contents
      FROM legacy_rows GROUP BY pallet_uuid
    ), legacy_detail_summary AS (
      SELECT pallet_uuid,
        jsonb_agg(jsonb_build_object(
          'itemId', item_id, 'itemCode', item_code,
          'lotId', lot_id, 'lotNumber', lot_number,
          'locationId', location_id, 'label', location_label, 'cartons', cartons
        ) ORDER BY item_code, lot_number, location_label) AS details
      FROM legacy_rows GROUP BY pallet_uuid
    ), original_manifest AS (
      SELECT pc.pallet_id,
        COALESCE(jsonb_agg(jsonb_build_object(
          'itemId', i.id, 'itemCode', i.code, 'itemName', i.name,
          'lotId', l.id, 'lotNumber', l.lot_number, 'expiryDate', l.expiry_date, 'cartons', pc.carton_count
        ) ORDER BY i.code, l.lot_number), '[]'::jsonb) AS contents,
        sum(pc.carton_count)::int AS cartons,
        min(w.vendor_party_id::text)::uuid AS organization_id,
        min(w.wrr_number) AS wrr_number
      FROM public.pallet_contents pc
      JOIN public.items i ON i.id = pc.item_id
      JOIN public.lots l ON l.id = pc.lot_id
      LEFT JOIN public.wrr_items wi ON wi.id = pc.wrr_item_id
      LEFT JOIN public.wrr_documents w ON w.id = wi.wrr_id
      GROUP BY pc.pallet_id
    ), matched AS (
      SELECT p.id, p.pallet_id, p.handling_unit_type, p.status, p.created_at,
        p.location_id, p.item_id, p.lot_id, p.wrr_item_id,
        COALESCE(manifest.organization_id, direct_wrr.vendor_party_id) AS organization_id,
        COALESCE(manifest.wrr_number, direct_wrr.wrr_number) AS wrr_number,
        COALESCE(manifest.cartons, p.carton_count)::int AS original_cartons,
        COALESCE(allocated.on_hand, origin.on_hand, current_units.on_hand, legacy.on_hand, 0)::int AS on_hand,
        COALESCE(allocated.available, origin.available, current_units.available, legacy.available, 0)::int AS available,
        COALESCE(allocated.reserved, origin.reserved, current_units.reserved, legacy.reserved, 0)::int AS reserved,
        (SELECT count(*)::int FROM public.inventory_units dispatched_unit WHERE dispatched_unit.pallet_ref = p.id AND dispatched_unit.status = 'dispatched') AS dispatched_cartons,
        CASE WHEN p.handling_unit_type = 'pallet'
          THEN COALESCE(allocated_locations.locations, original_locations.locations, current_units.locations, legacy_locations.locations, '[]'::jsonb)
          ELSE COALESCE(current_units.locations, '[]'::jsonb) END AS current_locations,
        CASE WHEN p.handling_unit_type = 'pallet'
          THEN CASE WHEN allocated.pallet_uuid IS NOT NULL
            THEN COALESCE(allocated_details.details, '[]'::jsonb)
            WHEN origin.pallet_ref IS NOT NULL
            THEN COALESCE(original_details.details, '[]'::jsonb)
            ELSE COALESCE(current_details.details, legacy_details.details, '[]'::jsonb)
          END
          ELSE '[]'::jsonb END AS location_allocations,
        CASE WHEN p.handling_unit_type = 'pallet'
          THEN CASE WHEN allocated.pallet_uuid IS NOT NULL
            THEN COALESCE(allocated_contents.contents, '[]'::jsonb)
            WHEN origin.pallet_ref IS NOT NULL
            THEN COALESCE(original_contents.contents, '[]'::jsonb)
            ELSE COALESCE(manifest.contents, current_units.contents, legacy_contents.contents, '[]'::jsonb)
          END
          ELSE COALESCE(current_units.contents, '[]'::jsonb) END AS contents
      FROM public.pallets p
      LEFT JOIN allocation_summary allocated ON allocated.pallet_uuid = p.id
      LEFT JOIN allocation_location_summary allocated_locations ON allocated_locations.pallet_uuid = p.id
      LEFT JOIN allocation_content_summary allocated_contents ON allocated_contents.pallet_uuid = p.id
      LEFT JOIN allocation_detail_summary allocated_details ON allocated_details.pallet_uuid = p.id
      LEFT JOIN unit_summary current_units ON current_units.handling_unit_id = p.id
      LEFT JOIN current_detail_summary current_details ON current_details.handling_unit_id = p.id
      LEFT JOIN original_summary origin ON origin.pallet_ref = p.id
      LEFT JOIN original_location_summary original_locations ON original_locations.pallet_ref = p.id
      LEFT JOIN original_content_summary original_contents ON original_contents.pallet_ref = p.id
      LEFT JOIN original_detail_summary original_details ON original_details.pallet_ref = p.id
      LEFT JOIN legacy_summary legacy ON legacy.pallet_uuid = p.id
      LEFT JOIN legacy_location_summary legacy_locations ON legacy_locations.pallet_uuid = p.id
      LEFT JOIN legacy_content_summary legacy_contents ON legacy_contents.pallet_uuid = p.id
      LEFT JOIN legacy_detail_summary legacy_details ON legacy_details.pallet_uuid = p.id
      LEFT JOIN original_manifest manifest ON manifest.pallet_id = p.id
      LEFT JOIN public.wrr_items wi ON wi.id = p.wrr_item_id
      LEFT JOIN public.wrr_documents direct_wrr ON direct_wrr.id = wi.wrr_id
      WHERE (
        ${search}::text IS NULL
        OR p.pallet_id ILIKE '%' || ${search} || '%'
        OR COALESCE(manifest.wrr_number, direct_wrr.wrr_number, '') ILIKE '%' || ${search} || '%'
        OR EXISTS (
          SELECT 1 FROM public.parties search_party
          WHERE search_party.id = COALESCE(manifest.organization_id, direct_wrr.vendor_party_id)
            AND search_party.name ILIKE '%' || ${search} || '%'
        )
        OR EXISTS (
          SELECT 1 FROM public.inventory_units search_unit
          JOIN public.locations search_location ON search_location.id = search_unit.location_id
          WHERE (search_unit.current_handling_unit_ref = p.id OR search_unit.pallet_ref = p.id)
            AND search_location.label ILIKE '%' || ${search} || '%'
        )
        OR EXISTS (
          SELECT 1 FROM public.inventory_units search_unit
          WHERE (search_unit.current_handling_unit_ref = p.id OR search_unit.pallet_ref = p.id)
            AND search_unit.carton_id ILIKE '%' || ${search} || '%'
        )
        OR EXISTS (
          SELECT 1 FROM public.inventory_units search_unit
          JOIN public.lots search_lot ON search_lot.id = search_unit.lot_id
          JOIN public.items search_item ON search_item.id = search_lot.item_id
          WHERE (search_unit.current_handling_unit_ref = p.id OR search_unit.pallet_ref = p.id)
            AND (search_item.code ILIKE '%' || ${search} || '%'
              OR search_item.name ILIKE '%' || ${search} || '%'
              OR search_lot.lot_number ILIKE '%' || ${search} || '%')
        )
        OR EXISTS (
          SELECT 1 FROM public.pallet_contents search_content
          JOIN public.items search_item ON search_item.id = search_content.item_id
          JOIN public.lots search_lot ON search_lot.id = search_content.lot_id
          WHERE search_content.pallet_id = p.id
            AND (search_item.code ILIKE '%' || ${search} || '%'
              OR search_item.name ILIKE '%' || ${search} || '%'
              OR search_lot.lot_number ILIKE '%' || ${search} || '%')
        )
        OR EXISTS (
          SELECT 1 FROM public.pallet_location_allocations search_allocation
          JOIN public.locations search_location ON search_location.id = search_allocation.location_id
          WHERE search_allocation.pallet_uuid = p.id
            AND search_location.label ILIKE '%' || ${search} || '%'
        )
        OR EXISTS (
          SELECT 1 FROM public.pallet_location_allocations search_allocation
          JOIN public.items search_item ON search_item.id = search_allocation.item_id
          JOIN public.lots search_lot ON search_lot.id = search_allocation.lot_id
          WHERE search_allocation.pallet_uuid = p.id
            AND (search_item.code ILIKE '%' || ${search} || '%'
              OR search_item.name ILIKE '%' || ${search} || '%'
              OR search_lot.lot_number ILIKE '%' || ${search} || '%')
        )
    )
    ), filtered AS (
      SELECT matched.* FROM matched
      WHERE (NOT ${opts.originalPalletsOnly === true} OR matched.handling_unit_type = 'pallet')
        AND (NOT ${opts.originalPalletsOnly === true} OR matched.on_hand > 0 OR matched.dispatched_cartons = 0)
        AND (${filter} = 'all'
        OR (${filter} = 'with-stock' AND matched.on_hand > 0)
        OR (${filter} = 'split' AND jsonb_array_length(matched.current_locations) > 1)
        OR (${filter} = 'reserved' AND matched.reserved > 0)
        OR (${filter} = 'inspection' AND EXISTS (
          SELECT 1 FROM public.inventory_units held
          WHERE (held.pallet_ref = matched.id OR held.current_handling_unit_ref = matched.id)
            AND held.status = 'quarantined'
        ))
        OR (${filter} = 'available' AND matched.on_hand > 0 AND matched.available > 0 AND matched.dispatched_cartons = 0)
        OR (${filter} = 'partially-dispatched' AND matched.on_hand > 0 AND matched.dispatched_cartons > 0)
        OR (${filter} = 'dispatched' AND matched.on_hand = 0 AND matched.dispatched_cartons > 0)
        OR (${filter} = 'no-stock' AND matched.on_hand = 0 AND matched.dispatched_cartons = 0)
        OR (${filter} = 'fully-reserved' AND matched.on_hand > 0 AND matched.available = 0 AND matched.reserved > 0 AND matched.dispatched_cartons = 0)
        OR (${filter} = 'unavailable' AND matched.on_hand > 0 AND matched.available = 0 AND matched.reserved = 0 AND matched.dispatched_cartons = 0))
    ), location_count AS (
      SELECT count(DISTINCT location.id)::int AS occupied_locations
      FROM filtered f
      CROSS JOIN LATERAL jsonb_array_elements(f.current_locations) current_location(value)
      JOIN public.locations location ON location.id = (current_location.value->>'id')::uuid
      WHERE f.handling_unit_type = 'pallet' AND f.status = 'active' AND f.on_hand > 0
        AND location.is_active = true AND location.location_type = 'storage'
    )
    SELECT filtered.*, org.name AS organization_name,
      count(*) OVER () AS total_count,
      count(*) FILTER (WHERE filtered.handling_unit_type = 'pallet' AND filtered.status = 'active' AND filtered.on_hand > 0) OVER () AS summary_original_pallets,
      COALESCE(sum(filtered.on_hand) FILTER (WHERE filtered.handling_unit_type = 'pallet' AND filtered.status = 'active' AND filtered.on_hand > 0) OVER (), 0) AS summary_cartons_on_hand,
      (SELECT occupied_locations FROM location_count) AS summary_occupied_locations,
      count(*) FILTER (WHERE filtered.handling_unit_type = 'pallet' AND jsonb_array_length(filtered.current_locations) > 1) OVER () AS summary_split_pallets,
      count(*) FILTER (WHERE filtered.handling_unit_type = 'pallet' AND filtered.reserved > 0) OVER () AS summary_reserved_pallets
    FROM filtered
    LEFT JOIN public.parties org ON org.id = filtered.organization_id
    ORDER BY
      CASE WHEN ${sort} = 'received-desc' THEN filtered.created_at END DESC,
      CASE WHEN ${sort} = 'received-asc' THEN filtered.created_at END ASC,
      CASE WHEN ${sort} = 'pallet-asc' THEN filtered.pallet_id END ASC,
      CASE WHEN ${sort} = 'pallet-desc' THEN filtered.pallet_id END DESC,
      CASE WHEN ${sort} = 'cartons-desc' THEN filtered.on_hand END DESC,
      CASE WHEN ${sort} = 'cartons-asc' THEN filtered.on_hand END ASC,
      filtered.pallet_id ASC
    LIMIT ${limit} OFFSET ${offset}
  `));

  const total = Number(raw[0]?.total_count ?? 0);
  return {
    rows: raw.map(toPalletRow),
    total,
    summary: {
      originalPallets: Number(raw[0]?.summary_original_pallets ?? 0),
      cartonsOnHand: Number(raw[0]?.summary_cartons_on_hand ?? 0),
      occupiedLocations: Number(raw[0]?.summary_occupied_locations ?? 0),
      splitPallets: Number(raw[0]?.summary_split_pallets ?? 0),
      reservedPallets: Number(raw[0]?.summary_reserved_pallets ?? 0),
    },
  };
}

export async function getPalletMonitoringDetail(db: DbLike, palletId: string): Promise<PalletMonitorRow | null> {
  const result = await listPalletMonitoring(db, { search: palletId, limit: 100 });
  return result.rows.find((row) => row.palletId === palletId) ?? null;
}

export type PalletBoxGroup = {
  handlingUnitId: string | null;
  handlingUnitCode: string | null;
  locationId: string;
  locationLabel: string | null;
  itemCode: string;
  itemName: string;
  lotNumber: string;
  onHand: number;
  available: number;
  reserved: number;
  cartonCount: number;
};

export async function listPalletBoxGroups(db: DbLike, palletId: string): Promise<PalletBoxGroup[]> {
  const result = rowsOf(await db.execute(sql`
    SELECT current.id AS handling_unit_id, current.pallet_id AS handling_unit_code,
      iu.location_id, loc.label AS location_label, item.code AS item_code, item.name AS item_name,
      lot.lot_number,
      count(*) FILTER (WHERE iu.status IN ('available','reserved','selected','quarantined'))::int AS on_hand,
      count(*) FILTER (WHERE iu.status = 'available')::int AS available,
      count(*) FILTER (WHERE iu.status IN ('reserved','selected'))::int AS reserved,
      count(*) FILTER (WHERE iu.status IN ('available','reserved','selected','quarantined'))::int AS carton_count
    FROM public.inventory_units iu
    JOIN public.lots lot ON lot.id = iu.lot_id
    JOIN public.items item ON item.id = lot.item_id
    JOIN public.locations loc ON loc.id = iu.location_id
    LEFT JOIN public.pallets current ON current.id = iu.current_handling_unit_ref
    WHERE iu.pallet_ref = (
      SELECT id FROM public.pallets WHERE pallet_id = ${palletId} AND handling_unit_type = 'pallet'
    )
    GROUP BY current.id, current.pallet_id, iu.location_id, loc.label, item.code, item.name, lot.lot_number
    ORDER BY loc.label, item.code, lot.lot_number
  `));
  return result.map((row) => ({
    handlingUnitId: typeof row.handling_unit_id === "string" ? row.handling_unit_id : null,
    handlingUnitCode: typeof row.handling_unit_code === "string" ? row.handling_unit_code : null,
    locationId: String(row.location_id),
    locationLabel: displayLocationLabel(typeof row.location_label === "string" ? row.location_label : null),
    itemCode: String(row.item_code),
    itemName: String(row.item_name),
    lotNumber: String(row.lot_number),
    onHand: Number(row.on_hand ?? 0),
    available: Number(row.available ?? 0),
    reserved: Number(row.reserved ?? 0),
    cartonCount: Number(row.carton_count ?? 0),
  }));
}

export type DigitalCartonRow = {
  cartonId: string;
  itemCode: string;
  lotNumber: string;
  locationLabel: string | null;
  currentHandlingUnit: string | null;
  status: string;
};

export type DigitalCartonDetail = DigitalCartonRow & {
  originalPallet: string | null;
  events: Array<{ status: string; location: string | null; actor: string | null; at: string; reason: string | null }>;
};

export async function getDigitalCartonDetail(db: DbLike, cartonId: string): Promise<DigitalCartonDetail | null> {
  const result = rowsOf(await db.execute(sql`
    SELECT iu.carton_id, item.code AS item_code, lot.lot_number,
      location.label AS location_label, current.pallet_id AS current_handling_unit,
      iu.status, original.pallet_id AS original_pallet,
      COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'status', history.new_status, 'location', event_location.label,
        'actor', profile.display_name, 'at', history.created_at, 'reason', history.reason
      ) ORDER BY history.created_at DESC) FROM public.carton_status_history history
      LEFT JOIN public.locations event_location ON event_location.id = history.location_id
      LEFT JOIN public.user_profiles profile ON profile.id = history.changed_by_user_id
      WHERE history.inventory_unit_id = iu.id), '[]'::jsonb) AS events
    FROM public.inventory_units iu
    JOIN public.lots lot ON lot.id = iu.lot_id
    JOIN public.items item ON item.id = lot.item_id
    LEFT JOIN public.locations location ON location.id = iu.location_id
    LEFT JOIN public.pallets original ON original.id = iu.pallet_ref
    LEFT JOIN public.pallets current ON current.id = iu.current_handling_unit_ref
    WHERE iu.carton_id = ${cartonId}
    LIMIT 1
  `));
  const row = result[0];
  if (!row) return null;
  return {
    cartonId: String(row.carton_id),
    itemCode: String(row.item_code),
    lotNumber: String(row.lot_number),
    locationLabel: displayLocationLabel(typeof row.location_label === "string" ? row.location_label : null),
    currentHandlingUnit: typeof row.current_handling_unit === "string" ? row.current_handling_unit : null,
    originalPallet: typeof row.original_pallet === "string" ? row.original_pallet : null,
    status: String(row.status),
    events: parseJson<Record<string, unknown>>(row.events).map((event) => ({
      status: String(event.status ?? "unknown"),
      location: typeof event.location === "string" ? event.location : null,
      actor: typeof event.actor === "string" ? event.actor : null,
      at: String(event.at ?? ""),
      reason: typeof event.reason === "string" ? event.reason : null,
    })),
  };
}

/** Called only after an operator expands a pallet/location's digital carton list. */
export async function listPalletDigitalCartons(db: DbLike, palletId: string, locationId: string, offset = 0): Promise<DigitalCartonRow[]> {
  const result = rowsOf(await db.execute(sql`
    SELECT iu.carton_id, item.code AS item_code, lot.lot_number,
      location.label AS location_label, current.pallet_id AS current_handling_unit,
      iu.status
    FROM public.inventory_units iu
    JOIN public.pallets original ON original.id = iu.pallet_ref
    JOIN public.lots lot ON lot.id = iu.lot_id
    JOIN public.items item ON item.id = lot.item_id
    JOIN public.locations location ON location.id = iu.location_id
    LEFT JOIN public.pallets current ON current.id = iu.current_handling_unit_ref
    WHERE original.pallet_id = ${palletId}
      AND original.handling_unit_type = 'pallet'
      AND iu.location_id = ${locationId}
      AND iu.status IN ('available','reserved','selected','quarantined')
    ORDER BY iu.unit_index, iu.carton_id
    LIMIT 101 OFFSET ${Math.max(0, offset)}
  `));
  return result.slice(0, 100).map((row) => ({
    cartonId: String(row.carton_id),
    itemCode: String(row.item_code),
    lotNumber: String(row.lot_number),
    locationLabel: displayLocationLabel(typeof row.location_label === "string" ? row.location_label : null),
    currentHandlingUnit: typeof row.current_handling_unit === "string" ? row.current_handling_unit : null,
    status: String(row.status),
  }));
}

export async function listLocationHandlingUnits(db: DbLike, locationId: string) {
  const result = rowsOf(await db.execute(sql`
    SELECT hu.id AS handling_unit_id, hu.pallet_id AS handling_unit_code, hu.handling_unit_type,
      original.pallet_id AS original_pallet_code,
      count(iu.id) FILTER (WHERE iu.status IN ('available','reserved','selected','quarantined'))::int AS on_hand,
      count(iu.id) FILTER (WHERE iu.status = 'available')::int AS available,
      count(iu.id) FILTER (WHERE iu.status IN ('reserved','selected'))::int AS reserved,
      COALESCE(jsonb_agg(DISTINCT jsonb_build_object(
        'itemCode', i.code, 'itemName', i.name, 'lotNumber', lot.lot_number
      )) FILTER (WHERE i.id IS NOT NULL), '[]'::jsonb) AS contents
    FROM public.inventory_units iu
    LEFT JOIN public.pallets hu ON hu.id = iu.current_handling_unit_ref
    LEFT JOIN public.pallets original ON original.id = iu.pallet_ref
    LEFT JOIN public.lots lot ON lot.id = iu.lot_id
    LEFT JOIN public.items i ON i.id = lot.item_id
    WHERE iu.location_id = ${locationId}
      AND iu.status IN ('available','reserved','selected','quarantined')
    GROUP BY hu.id, hu.pallet_id, hu.handling_unit_type, original.id, original.pallet_id
    HAVING count(iu.id) FILTER (WHERE iu.status IN ('available','reserved','selected','quarantined')) > 0
    ORDER BY hu.handling_unit_type NULLS LAST, hu.pallet_id NULLS LAST, original.pallet_id NULLS LAST
  `));
  return result.map((row) => ({
    id: `${String(row.handling_unit_id ?? "legacy")}:${String(row.original_pallet_code ?? "unlinked")}:${locationId}`,
    handlingUnitCode: typeof row.handling_unit_code === "string" ? row.handling_unit_code : null,
    handlingUnitType: row.handling_unit_type === "tote" ? "tote" as const : row.handling_unit_type === "pallet" ? "pallet" as const : null,
    originalPalletCode: typeof row.original_pallet_code === "string" ? row.original_pallet_code : null,
    onHand: Number(row.on_hand ?? 0),
    available: Number(row.available ?? 0),
    reserved: Number(row.reserved ?? 0),
    contents: parseJson<{ itemCode: string; itemName: string; lotNumber: string }>(row.contents),
  }));
}

export type PalletEventRow = {
  eventType: string;
  eventData: Record<string, unknown>;
  createdAt: Date;
  actorName: string;
};

function toPalletEvent(row: RawRow): PalletEventRow {
  return {
    eventType: String(row.event_type),
    eventData: typeof row.event_data === "object" && row.event_data !== null ? row.event_data as Record<string, unknown> : {},
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at)),
    actorName: typeof row.actor_name === "string" ? row.actor_name : "Warehouse user",
  };
}

export async function listPalletEventsForPallets(db: DbLike, palletIds: string[]): Promise<Record<string, PalletEventRow[]>> {
  const ids = [...new Set(palletIds)].filter(Boolean);
  if (ids.length === 0) return {};
  const result = rowsOf(await db.execute(sql`
    WITH ranked_events AS (
      SELECT pallet.pallet_id, event.event_type, event.event_data, event.created_at,
        profile.display_name AS actor_name,
        row_number() OVER (PARTITION BY pallet.pallet_id ORDER BY event.created_at DESC) AS position
      FROM public.pallet_events event
      JOIN public.pallets pallet ON pallet.id = event.pallet_id
      LEFT JOIN public.user_profiles profile ON profile.id = event.actor_user_id
      WHERE pallet.pallet_id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
    )
    SELECT * FROM ranked_events WHERE position <= 100
    ORDER BY pallet_id, created_at DESC
  `));
  const output: Record<string, PalletEventRow[]> = {};
  for (const row of result) {
    const palletId = String(row.pallet_id);
    (output[palletId] ??= []).push(toPalletEvent(row));
  }
  return output;
}

export async function listPalletEvents(db: DbLike, palletId: string) {
  const result = rowsOf(await db.execute(sql`
    SELECT event.event_type, event.event_data, event.created_at,
      profile.display_name AS actor_name
    FROM public.pallet_events event
    JOIN public.pallets pallet ON pallet.id = event.pallet_id
    LEFT JOIN public.user_profiles profile ON profile.id = event.actor_user_id
    WHERE pallet.pallet_id = ${palletId}
    ORDER BY event.created_at DESC
    LIMIT 100
  `));
  return result.map(toPalletEvent);
}
