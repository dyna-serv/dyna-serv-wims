import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

type DbLike = { execute: (query: string | SQLWrapper) => Promise<unknown> };
type RawRow = Record<string, unknown>;

function rowsOf(result: unknown): RawRow[] {
  if (Array.isArray(result)) return result as RawRow[];
  const value = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(value) ? value as RawRow[] : [];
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
  currentLocations: Array<{ id: string; label: string | null; cartons: number }>;
  contents: Array<{ itemId: string; itemCode: string; itemName: string; lotId: string; lotNumber: string; expiryDate: string | null; cartons: number }>;
};

export type PalletMonitorResult = { rows: PalletMonitorRow[]; total: number };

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
  locations: Array<{ id: string; label: string | null; cartons: number; cartonIds: string[] }>;
};

/** Original receiving pallet identity nested under the item's lot in Stock View. */
export async function listStockPalletTraceability(db: DbLike): Promise<Record<string, StockPalletTrace[]>> {
  const result = rowsOf(await db.execute(sql`
    WITH location_units AS (
      SELECT iu.pallet_ref, iu.lot_id, l.id AS location_id, l.label,
        count(*) FILTER (WHERE iu.status IN ('available','reserved','selected','quarantined'))::int AS cartons,
        count(*) FILTER (WHERE iu.status='available')::int AS available,
        count(*) FILTER (WHERE iu.status IN ('reserved','selected'))::int AS reserved,
        COALESCE(jsonb_agg(iu.carton_id ORDER BY iu.unit_index)
          FILTER (WHERE iu.status IN ('available','reserved','selected','quarantined')), '[]'::jsonb) AS carton_ids
      FROM public.inventory_units iu
      JOIN public.locations l ON l.id=iu.location_id
      WHERE iu.pallet_ref IS NOT NULL
      GROUP BY iu.pallet_ref, iu.lot_id, l.id, l.label
      HAVING count(*) FILTER (WHERE iu.status IN ('available','reserved','selected','quarantined')) > 0
    ), pallet_lots AS (
      SELECT p.id AS pallet_uuid, p.pallet_id, lu.lot_id,
        sum(lu.cartons)::int AS cartons,
        sum(lu.available)::int AS available,
        sum(lu.reserved)::int AS reserved,
        jsonb_agg(jsonb_build_object('id',lu.location_id,'label',lu.label,
          'cartons',lu.cartons,'cartonIds',lu.carton_ids) ORDER BY lu.label) AS locations
      FROM public.pallets p
      JOIN location_units lu ON lu.pallet_ref=p.id
      WHERE p.handling_unit_type='pallet'
      GROUP BY p.id,p.pallet_id,lu.lot_id
    )
    SELECT lot_id,pallet_id,cartons,available,reserved,locations
    FROM pallet_lots ORDER BY pallet_id
  `));
  const output: Record<string, StockPalletTrace[]> = {};
  for (const row of result) {
    const lotId = String(row.lot_id);
    (output[lotId] ??= []).push({
      palletId: String(row.pallet_id),
      cartonCount: Number(row.cartons ?? 0),
      available: Number(row.available ?? 0),
      reserved: Number(row.reserved ?? 0),
      locations: parseJson<{ id: string; label: string | null; cartons: number; cartonIds: unknown }>(row.locations).map((location) => ({
        ...location,
        cartonIds: parseJson<string>(location.cartonIds),
      })),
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
    currentLocations: parseJson(row.current_locations),
    contents: parseJson(row.contents),
  };
}

export async function listPalletMonitoring(
  db: DbLike,
  opts: { search?: string | null; limit?: number; offset?: number } = {},
): Promise<PalletMonitorResult> {
  const search = opts.search?.trim() || null;
  const limit = Math.min(100, Math.max(1, opts.limit ?? 25));
  const offset = Math.max(0, opts.offset ?? 0);
  const raw = rowsOf(await db.execute(sql`
    WITH location_rows AS (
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
        COALESCE(origin.on_hand, current_units.on_hand, 0)::int AS on_hand,
        COALESCE(origin.available, current_units.available, 0)::int AS available,
        COALESCE(origin.reserved, current_units.reserved, 0)::int AS reserved,
        CASE WHEN p.handling_unit_type = 'pallet'
          THEN COALESCE(original_locations.locations, '[]'::jsonb)
          ELSE COALESCE(current_units.locations, '[]'::jsonb) END AS current_locations,
        CASE WHEN p.handling_unit_type = 'pallet'
          THEN CASE WHEN origin.pallet_ref IS NOT NULL
            THEN COALESCE(original_contents.contents, '[]'::jsonb)
            ELSE COALESCE(manifest.contents, current_units.contents, '[]'::jsonb)
          END
          ELSE COALESCE(current_units.contents, '[]'::jsonb) END AS contents
      FROM public.pallets p
      LEFT JOIN unit_summary current_units ON current_units.handling_unit_id = p.id
      LEFT JOIN original_summary origin ON origin.pallet_ref = p.id
      LEFT JOIN original_location_summary original_locations ON original_locations.pallet_ref = p.id
      LEFT JOIN original_content_summary original_contents ON original_contents.pallet_ref = p.id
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
          JOIN public.lots search_lot ON search_lot.id = search_unit.lot_id
          JOIN public.items search_item ON search_item.id = search_lot.item_id
          WHERE (search_unit.current_handling_unit_ref = p.id OR search_unit.pallet_ref = p.id)
            AND (search_item.code ILIKE '%' || ${search} || '%'
              OR search_item.name ILIKE '%' || ${search} || '%'
              OR search_lot.lot_number ILIKE '%' || ${search} || '%'
              OR search_unit.carton_id ILIKE '%' || ${search} || '%')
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
      )
    )
    SELECT matched.*, org.name AS organization_name,
      (SELECT count(*)::int FROM matched) AS total_count
    FROM matched
    LEFT JOIN public.parties org ON org.id = matched.organization_id
    ORDER BY matched.created_at DESC, matched.pallet_id
    LIMIT ${limit} OFFSET ${offset}
  `));

  const total = Number(raw[0]?.total_count ?? 0);
  return { rows: raw.map(toPalletRow), total };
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
  cartonIds: string[];
};

export async function listPalletBoxGroups(db: DbLike, palletId: string): Promise<PalletBoxGroup[]> {
  const result = rowsOf(await db.execute(sql`
    SELECT current.id AS handling_unit_id, current.pallet_id AS handling_unit_code,
      iu.location_id, loc.label AS location_label, item.code AS item_code, item.name AS item_name,
      lot.lot_number,
      count(*) FILTER (WHERE iu.status IN ('available','reserved','selected','quarantined'))::int AS on_hand,
      count(*) FILTER (WHERE iu.status = 'available')::int AS available,
      count(*) FILTER (WHERE iu.status IN ('reserved','selected'))::int AS reserved,
      COALESCE(jsonb_agg(iu.carton_id ORDER BY iu.unit_index)
        FILTER (WHERE iu.status IN ('available','reserved','selected','quarantined')), '[]'::jsonb) AS carton_ids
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
    locationLabel: typeof row.location_label === "string" ? row.location_label : null,
    itemCode: String(row.item_code),
    itemName: String(row.item_name),
    lotNumber: String(row.lot_number),
    onHand: Number(row.on_hand ?? 0),
    available: Number(row.available ?? 0),
    reserved: Number(row.reserved ?? 0),
    cartonIds: parseJson(row.carton_ids),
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
  return result.map((row) => ({
    eventType: String(row.event_type),
    eventData: typeof row.event_data === "object" && row.event_data !== null ? row.event_data as Record<string, unknown> : {},
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at)),
    actorName: typeof row.actor_name === "string" ? row.actor_name : "Warehouse user",
  }));
}

export async function getCartonMonitoringDetail(db: DbLike, cartonId: string) {
  const result = rowsOf(await db.execute(sql`
    SELECT iu.id, iu.unit_id, iu.carton_id, iu.status, iu.unit_index,
      lot.id AS lot_id, lot.lot_number, lot.expiry_date,
      item.id AS item_id, item.code AS item_code, item.name AS item_name,
      location.id AS location_id, location.label AS location_label,
      original.pallet_id AS original_pallet_id,
      current.pallet_id AS current_handling_unit_code,
      current.handling_unit_type,
      pick.id AS pick_list_id, pick.pick_list_number
    FROM public.inventory_units iu
    JOIN public.lots lot ON lot.id = iu.lot_id
    JOIN public.items item ON item.id = lot.item_id
    JOIN public.locations location ON location.id = iu.location_id
    LEFT JOIN public.pallets original ON original.id = iu.pallet_ref
    LEFT JOIN public.pallets current ON current.id = iu.current_handling_unit_ref
    LEFT JOIN public.pick_list_items line ON line.id = iu.pick_list_item_id
    LEFT JOIN public.pick_lists pick ON pick.id = line.pick_list_id
    WHERE iu.carton_id = ${cartonId}
    LIMIT 1
  `));
  if (!result[0]) return null;
  const row = result[0];
  const history = rowsOf(await db.execute(sql`
    SELECT previous_status, new_status, location_id, reason, created_at
    FROM public.carton_status_history
    WHERE inventory_unit_id = ${String(row.id)}
    ORDER BY created_at DESC
    LIMIT 100
  `));
  return {
    id: String(row.id),
    unitId: String(row.unit_id),
    cartonId: String(row.carton_id),
    status: String(row.status),
    itemId: String(row.item_id),
    itemCode: String(row.item_code),
    itemName: String(row.item_name),
    lotId: String(row.lot_id),
    lotNumber: String(row.lot_number),
    expiryDate: typeof row.expiry_date === "string" ? row.expiry_date : null,
    locationId: String(row.location_id),
    locationLabel: typeof row.location_label === "string" ? row.location_label : null,
    originalPalletId: typeof row.original_pallet_id === "string" ? row.original_pallet_id : null,
    currentHandlingUnitCode: typeof row.current_handling_unit_code === "string" ? row.current_handling_unit_code : null,
    currentHandlingUnitType: row.handling_unit_type === "tote" ? "tote" : row.handling_unit_type === "pallet" ? "pallet" : null,
    pickListId: typeof row.pick_list_id === "string" ? row.pick_list_id : null,
    pickListNumber: typeof row.pick_list_number === "string" ? row.pick_list_number : null,
    history: history.map((entry) => ({
      previousStatus: typeof entry.previous_status === "string" ? entry.previous_status : null,
      newStatus: String(entry.new_status),
      reason: typeof entry.reason === "string" ? entry.reason : null,
      createdAt: entry.created_at instanceof Date ? entry.created_at : new Date(String(entry.created_at)),
    })),
  };
}
