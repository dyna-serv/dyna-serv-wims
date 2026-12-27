import { sql } from "drizzle-orm";
import { displayLocationLabel } from "@/lib/location-map/label";
import { buildWarehouseMapCells, WAREHOUSE_RACK_LAYOUT, type RackLayout, type WarehouseMapCell } from "@/lib/location-map/layout";
import type { LocationMapRow } from "@/lib/db/queries/locations";

type LayoutDb = { execute: (query: ReturnType<typeof sql>) => Promise<unknown> };

export type SavedMapCell = WarehouseMapCell & { id: string | null; locationId: string | null; isDisabled: boolean; lengthCm?: number | null; widthCm?: number | null; heightCm?: number | null; maxCbmOverride?: number | null; locationLengthCm?: number | null; locationWidthCm?: number | null; locationHeightCm?: number | null; locationMaxCbm?: number | null; maxWeightKg?: number | null; maxPalletCount?: number; maxStackHeightCm?: number | null; activePalletCount?: number; stagedPalletCount?: number; activePalletCbm?: number; stagedPalletCbm?: number };
export type SavedWarehouseLayout = {
  version: number;
  editingReady: boolean;
  editingIssues: string[];
  racks: RackLayout[];
  cells: SavedMapCell[];
  merges: Array<{ locationId: string; label: string; componentCount: number }>;
  capacitySettings: Array<{ locationId: string; lengthCm: number | null; widthCm: number | null; heightCm: number | null; manualMaxCbm: number | null; baselineMaxCbm: number }>;
  physicalLimits?: Array<{ locationId: string; maxWeightKg: number | null; maxPalletCount: number; maxStackHeightCm: number | null }>;
  levelDefaults: Array<{ rackId: string; level: number; lengthCm: number | null; widthCm: number | null; heightCm: number | null; maxCbm: number | null }>;
  areas?: Array<{ id: string; code: string; name: string; areaType: string; x: number; y: number; width: number; height: number; locationId: string | null }>;
};

/** One hit target per operational merge while retaining every physical cell in storage. */
export function operationalMapCells(layout: SavedWarehouseLayout): SavedMapCell[] {
  const mergedIds = new Set(layout.merges.map((merge) => merge.locationId));
  const groups = new Map<string, SavedMapCell[]>();
  const normal: SavedMapCell[] = [];
  for (const cell of layout.cells) {
    if (cell.locationId && mergedIds.has(cell.locationId)) {
      const group = groups.get(cell.locationId) ?? [];
      group.push(cell);
      groups.set(cell.locationId, group);
    } else {
      normal.push(cell);
    }
  }
  for (const [locationId, group] of groups) {
    const x = Math.min(...group.map((cell) => cell.x));
    const y = Math.min(...group.map((cell) => cell.y));
    const right = Math.max(...group.map((cell) => cell.x + cell.width));
    const bottom = Math.max(...group.map((cell) => cell.y + cell.height));
    const levels = group.map((cell) => Number(cell.level));
    normal.push({
      ...group[0], key: `merged:${locationId}`, id: null,
      level: `${Math.min(...levels)}–${Math.max(...levels)}`,
      x, y, width: right - x, height: bottom - y,
    });
  }
  return normal;
}

/** Decorate live rows with saved physical coordinates without changing their IDs or tags. */
export function withWarehouseMapCoordinates(rows: LocationMapRow[], layout: SavedWarehouseLayout): LocationMapRow[] {
  const byId = new Map<string, SavedMapCell>();
  const byLabel = new Map<string, SavedMapCell>();
  for (const cell of operationalMapCells(layout)) {
    if (cell.locationId) byId.set(cell.locationId, cell);
    if (layout.version === 0) byLabel.set(cell.label, cell);
  }
  return rows.map((row) => {
    const cell = byId.get(row.id) ?? (layout.version === 0 && row.label ? byLabel.get(row.label) : undefined);
    return cell ? { ...row, mapRack: cell.rack, mapLevel: cell.level, mapPosition: cell.position } : row;
  });
}

/** Read the saved geometry and stable location links after the caller checks locations.read. */
export async function getSavedWarehouseLayout(db: LayoutDb): Promise<SavedWarehouseLayout> {
  let settings: Array<{ version: number; editing_issues: string[] }>;
  try {
    settings = await db.execute(sql`
      SELECT version,
        array_remove(ARRAY[
          CASE WHEN to_regprocedure('public.configure_warehouse_location_capacity(integer,uuid,numeric,numeric,numeric,numeric,boolean)') IS NULL THEN 'configure_warehouse_location_capacity' END,
          CASE WHEN to_regprocedure('public.bulk_configure_warehouse_storage_positions(integer,uuid[],jsonb,boolean,jsonb,boolean,boolean)') IS NULL THEN 'bulk_configure_warehouse_storage_positions' END,
          CASE WHEN to_regprocedure('public.configure_warehouse_storage_position_limits(integer,uuid,numeric,integer,numeric)') IS NULL THEN 'configure_warehouse_storage_position_limits' END
        ],NULL) AS editing_issues
      FROM public.warehouse_layout WHERE singleton = true
    `) as Array<{ version: number; editing_issues: string[] }>;
  } catch (error) {
    // The application can be deployed before the separately approved data
    // migration. Keep monitoring available until that migration is applied.
    const code = (error as { code?: string; cause?: { code?: string } })?.code
      ?? (error as { cause?: { code?: string } })?.cause?.code;
    if (code !== "42P01") throw error;
    return {
      version: 0,
      editingReady: false,
      editingIssues: ["warehouse_layout table is missing"],
      racks: [...WAREHOUSE_RACK_LAYOUT],
      cells: buildWarehouseMapCells().map((cell) => ({ ...cell, id: null, locationId: null, isDisabled: false })),
      merges: [],
      capacitySettings: [],
      levelDefaults: [],
      areas: [],
    };
  }
  const editingIssues = settings[0]?.editing_issues ?? ["warehouse_layout singleton row is missing"];
  const rackRows = await db.execute(sql`
    SELECT id, code, name, level_count, position_count, map_x, map_y, map_width, map_height,
           rotation_degrees, vertical_positions,default_length_cm,default_width_cm,default_height_cm,default_max_cbm
    FROM public.warehouse_racks WHERE is_active = true ORDER BY code
  `) as Array<{
    id: string; code: string; name: string; level_count: number; position_count: number;
    map_x: string; map_y: string; map_width: string; map_height: string;
    rotation_degrees: number; vertical_positions: boolean;
    default_length_cm: string | null; default_width_cm: string | null; default_height_cm: string | null; default_max_cbm: string | null;
  }>;
  const cellRows = await db.execute(sql`
    SELECT c.id, c.rack_id, c.level_number, c.position_number, c.location_id, l.label, c.is_disabled,
      c.length_cm,c.width_cm,c.height_cm,c.max_cbm_override,
      l.length_cm AS location_length_cm,l.width_cm AS location_width_cm,l.height_cm AS location_height_cm,
      l.max_cbm_capacity,l.max_weight_kg,l.max_pallet_count,l.max_stack_height_cm,
      (SELECT COUNT(DISTINCT p.id)::integer FROM public.pallets p WHERE p.status='active' AND
        (p.location_id=l.id OR EXISTS(SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id AND a.location_id=l.id))) AS active_pallet_count,
      (SELECT COUNT(DISTINCT d.id)::integer FROM public.receiving_pallet_draft_allocations a
        JOIN public.receiving_pallet_drafts d ON d.id=a.draft_id WHERE a.location_id=l.id AND d.status='staged') AS staged_pallet_count,
      COALESCE((SELECT sum(a.carton_count*a.unit_cbm) FROM public.pallet_location_allocations a
        JOIN public.pallets p ON p.id=a.pallet_uuid WHERE a.location_id=l.id AND p.status='active'),0)
        + COALESCE((SELECT sum(pc.carton_count*COALESCE(pc.unit_cbm_snapshot,wi.unit_cbm,0))
          FROM public.pallets p JOIN public.pallet_contents pc ON pc.pallet_id=p.id
          LEFT JOIN public.wrr_items wi ON wi.id=pc.wrr_item_id
          WHERE p.location_id=l.id AND p.status='active'
            AND NOT EXISTS (SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id)),0)
        AS active_pallet_cbm,
      COALESCE((SELECT sum(a.carton_count*a.unit_cbm) FROM public.receiving_pallet_draft_allocations a
        JOIN public.receiving_pallet_drafts d ON d.id=a.draft_id
        WHERE a.location_id=l.id AND d.status='staged'
          AND NOT EXISTS (SELECT 1 FROM public.pallet_location_allocations ca
            JOIN public.pallets cp ON cp.id=ca.pallet_uuid
            WHERE ca.draft_id=d.id AND ca.location_id=l.id AND cp.status='active')),0) AS staged_pallet_cbm
    FROM public.warehouse_map_cells c
    JOIN public.warehouse_racks r ON r.id = c.rack_id AND r.is_active = true
    LEFT JOIN public.locations l ON l.id = c.location_id
  `) as Array<{
    id: string; rack_id: string; level_number: number; position_number: number;
    location_id: string | null; label: string | null; is_disabled: boolean;
    length_cm: string | null; width_cm: string | null; height_cm: string | null; max_cbm_override: string | null;
    location_length_cm: string | null; location_width_cm: string | null; location_height_cm: string | null;
    max_cbm_capacity: string | null; max_weight_kg: string | null; max_pallet_count: number; max_stack_height_cm: string | null;
    active_pallet_count: number; staged_pallet_count: number;
    active_pallet_cbm: string | null; staged_pallet_cbm: string | null;
  }>;
  const mergeRows = await db.execute(sql`
    SELECT m.merged_location_id, l.label, count(*)::integer AS component_count
    FROM public.warehouse_location_merge_members m
    JOIN public.locations l ON l.id=m.merged_location_id
    WHERE m.ended_at IS NULL
    GROUP BY m.merged_location_id,l.label
    ORDER BY l.label
  `) as Array<{ merged_location_id: string; label: string; component_count: number }>;
  const capacityRows = await db.execute(sql`
    SELECT location_id,configured_length_cm,configured_width_cm,configured_height_cm,
           manual_max_cbm,baseline_max_cbm
    FROM public.warehouse_location_capacity_settings
  `) as Array<{
    location_id: string; configured_length_cm: string | null; configured_width_cm: string | null;
    configured_height_cm: string | null; manual_max_cbm: string | null; baseline_max_cbm: string;
  }>;
  const physicalLimitRows = await db.execute(sql`
    SELECT id,max_weight_kg,max_pallet_count,max_stack_height_cm
    FROM public.locations WHERE location_type='storage' AND is_active=true
  `) as Array<{ id: string; max_weight_kg: string | null; max_pallet_count: number; max_stack_height_cm: string | null }>;
  const racks: RackLayout[] = rackRows.map((row) => ({
    id: row.id, rack: row.code, name: row.name, levels: row.level_count, positions: row.position_count,
    x: Number(row.map_x), y: Number(row.map_y), width: Number(row.map_width), height: Number(row.map_height),
    verticalPositions: row.vertical_positions,
    rotationDegrees: row.rotation_degrees,
    defaultLengthCm: row.default_length_cm === null ? null : Number(row.default_length_cm),
    defaultWidthCm: row.default_width_cm === null ? null : Number(row.default_width_cm),
    defaultHeightCm: row.default_height_cm === null ? null : Number(row.default_height_cm),
    defaultMaxCbm: row.default_max_cbm === null ? null : Number(row.default_max_cbm),
  }));
  const byRackId = new Map(rackRows.map((row) => [row.id, row]));
  const cells: SavedMapCell[] = cellRows.map((row) => {
    const rack = byRackId.get(row.rack_id)!;
    const width = Number(rack.map_width) / (rack.vertical_positions ? rack.level_count : rack.position_count);
    const height = Number(rack.map_height) / (rack.vertical_positions ? rack.position_count : rack.level_count);
    const x = Number(rack.map_x) + (rack.vertical_positions ? rack.level_count - row.level_number : row.position_number - 1) * width;
    const y = Number(rack.map_y) + (rack.vertical_positions ? rack.position_count - row.position_number : rack.level_count - row.level_number) * height;
    const label = row.label ?? `${rack.code}${row.level_number}-${String(row.position_number).padStart(2, "0")}`;
    return { id: row.id, key: row.id,
      rack: rack.code, level: String(row.level_number), position: String(row.position_number),
      label, x, y, width, height, locationId: row.location_id, isDisabled: row.is_disabled,
      lengthCm: row.length_cm === null ? null : Number(row.length_cm), widthCm: row.width_cm === null ? null : Number(row.width_cm),
      heightCm: row.height_cm === null ? null : Number(row.height_cm), maxCbmOverride: row.max_cbm_override === null ? null : Number(row.max_cbm_override),
      locationLengthCm: row.location_length_cm === null ? null : Number(row.location_length_cm),
      locationWidthCm: row.location_width_cm === null ? null : Number(row.location_width_cm),
      locationHeightCm: row.location_height_cm === null ? null : Number(row.location_height_cm),
      locationMaxCbm: row.max_cbm_capacity === null ? null : Number(row.max_cbm_capacity),
      maxWeightKg: row.max_weight_kg === null ? null : Number(row.max_weight_kg), maxPalletCount: row.max_pallet_count,
      maxStackHeightCm: row.max_stack_height_cm === null ? null : Number(row.max_stack_height_cm),
      activePalletCount: row.active_pallet_count, stagedPalletCount: row.staged_pallet_count,
      activePalletCbm: Number(row.active_pallet_cbm ?? 0), stagedPalletCbm: Number(row.staged_pallet_cbm ?? 0) };
  });
  const levelDefaultRows = await db.execute(sql`SELECT rack_id,level_number,length_cm,width_cm,height_cm,max_cbm FROM public.warehouse_rack_level_defaults`) as Array<{rack_id:string;level_number:number;length_cm:string|null;width_cm:string|null;height_cm:string|null;max_cbm:string|null}>;
  const areaRows = await db.execute(sql`SELECT id,code,name,area_type,map_x,map_y,map_width,map_height,location_id FROM public.warehouse_areas WHERE is_active=true ORDER BY code`) as Array<{id:string;code:string;name:string;area_type:string;map_x:string;map_y:string;map_width:string;map_height:string;location_id:string|null}>;
  return { version: Number(settings[0]?.version ?? 1), editingReady: editingIssues.length === 0, editingIssues, racks, cells,
    merges: mergeRows.map((row) => ({ locationId: row.merged_location_id, label: displayLocationLabel(row.label) ?? row.label, componentCount: row.component_count })),
    capacitySettings: capacityRows.map((row) => ({
      locationId: row.location_id,
      lengthCm: row.configured_length_cm === null ? null : Number(row.configured_length_cm),
      widthCm: row.configured_width_cm === null ? null : Number(row.configured_width_cm),
      heightCm: row.configured_height_cm === null ? null : Number(row.configured_height_cm),
      manualMaxCbm: row.manual_max_cbm === null ? null : Number(row.manual_max_cbm),
      baselineMaxCbm: Number(row.baseline_max_cbm),
    })),
    physicalLimits: physicalLimitRows.map((row) => ({ locationId: row.id,
      maxWeightKg: row.max_weight_kg === null ? null : Number(row.max_weight_kg),
      maxPalletCount: row.max_pallet_count,
      maxStackHeightCm: row.max_stack_height_cm === null ? null : Number(row.max_stack_height_cm) })),
    levelDefaults: levelDefaultRows.map((row)=>({rackId:row.rack_id,level:row.level_number,lengthCm:row.length_cm===null?null:Number(row.length_cm),widthCm:row.width_cm===null?null:Number(row.width_cm),heightCm:row.height_cm===null?null:Number(row.height_cm),maxCbm:row.max_cbm===null?null:Number(row.max_cbm)})),
    areas:areaRows.map((row)=>({id:row.id,code:row.code,name:row.name,areaType:row.area_type,x:Number(row.map_x),y:Number(row.map_y),width:Number(row.map_width),height:Number(row.map_height),locationId:row.location_id})) };
}
