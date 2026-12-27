import { NextResponse } from "next/server";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { parties, partyRoles, partyRbeClassifications, partyFlowRelationships, items, itemOrganizationLinks, locations } from "@/lib/db/schema";
import { asc, eq } from "drizzle-orm";
import { listLocationMapRows } from "@/lib/db/queries/locations";
import { getSavedWarehouseLayout, withWarehouseMapCoordinates } from "@/lib/db/queries/warehouse-layout";

function csvCell(value: unknown): string {
  const raw = value instanceof Date ? value.toISOString() : String(value ?? "");
  const text = typeof value === "string" && /^[\s]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function toCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return "";
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return [columns.map(csvCell).join(","), ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(","))].join("\n") + "\n";
}

export async function GET(request: Request) {
  const tab = new URL(request.url).searchParams.get("tab") ?? "parties";
  if (!["parties", "items", "locations"].includes(tab)) {
    return NextResponse.json({ error: "Unknown Data Management section." }, { status: 400 });
  }
  const resolver = await createPageResolver();
  const capability = tab === "items" ? "items.read" : tab === "locations" ? "locations.read" : "parties.read";
  const permission = await requirePermission(resolver, capability);
  if (permission.kind !== "authorized") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  let rows: Array<Record<string, unknown>>;
  if (tab === "items") {
    const [itemRows, linkRows] = await Promise.all([
      db.select().from(items).orderBy(asc(items.code)),
      db.select({ itemId: itemOrganizationLinks.itemId, organizationCode: parties.code })
        .from(itemOrganizationLinks)
        .innerJoin(parties, eq(parties.id, itemOrganizationLinks.partyId)),
    ]);
    const codesByItem = new Map<string, string[]>();
    for (const link of linkRows) {
      codesByItem.set(link.itemId, [...(codesByItem.get(link.itemId) ?? []), link.organizationCode]);
    }
    rows = itemRows.map((item) => ({
      ...item,
      organization_codes: (codesByItem.get(item.id) ?? []).join("|"),
    })) as Array<Record<string, unknown>>;
  } else if (tab === "locations") {
    const [locationRows, layout] = await Promise.all([
      db.select().from(locations).orderBy(asc(locations.label)),
      getSavedWarehouseLayout(db),
    ]);
    const mappedLocationIds = layout.version === 0
      ? undefined
      : new Set(layout.cells.map((cell) => cell.locationId).filter((id): id is string => Boolean(id)));
    const mapRows = await listLocationMapRows(db, mappedLocationIds);
    const mappedRows = withWarehouseMapCoordinates(mapRows, layout);
    const mapDetailsById = new Map(mappedRows.map((row) => [row.id, row]));
    rows = locationRows.map((row) => {
      const mapRow = mapDetailsById.get(row.id);
      return {
        ...row,
        map_rack: mapRow?.mapRack ?? "",
        map_level: mapRow?.mapLevel ?? "",
        map_position: mapRow?.mapPosition ?? "",
        is_mapped: mapRow?.isMapped ?? false,
        occupied_cbm: mapRow?.occupiedCbm ?? 0,
        utilization_pct: mapRow?.utilizationPct ?? "",
        layout_status: mapRow?.status ?? "unavailable",
      };
    }) as Array<Record<string, unknown>>;
  } else {
    const partyRows = await db.select().from(parties).orderBy(asc(parties.code));
    const roleRows = await db.select({ partyId: partyRoles.partyId, role: partyRoles.role }).from(partyRoles);
    const flowRows = await db.select({
      partyId: partyFlowRelationships.partyId,
      relationship: partyFlowRelationships.relationship,
    }).from(partyFlowRelationships).where(eq(partyFlowRelationships.isActive, true));
    let rbeRows: Array<{ partyId: string; classification: string }>;
    try {
      rbeRows = await db
        .select({
          partyId: partyRbeClassifications.partyId,
          classification: partyRbeClassifications.classification,
        })
        .from(partyRbeClassifications);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const causeMessage =
        error && typeof error === "object" && "cause" in error
          ? String((error as { cause?: unknown }).cause)
          : "";
      if (
        message.includes('relation "party_rbe_classifications" does not exist') ||
        causeMessage.includes('relation "party_rbe_classifications" does not exist')
      ) {
        return NextResponse.json(
          {
            error:
              "Organization export is temporarily unavailable because the canonical RBE classification table is not installed. Apply the approved enrollment migration before exporting party data.",
          },
          { status: 503 },
        );
      }
      throw error;
    }
    const roles = new Map<string, string[]>();
    const rbes = new Map<string, string[]>();
    const flows = new Map<string, string[]>();
    for (const row of roleRows) roles.set(row.partyId, [...(roles.get(row.partyId) ?? []), row.role]);
    for (const row of rbeRows) rbes.set(row.partyId, [...(rbes.get(row.partyId) ?? []), row.classification.toUpperCase()]);
    for (const row of flowRows) flows.set(row.partyId, [...(flows.get(row.partyId) ?? []), row.relationship]);
    rows = partyRows.map((row) => ({ ...row, roles: roles.get(row.id)?.join("|") ?? "", rbe_classifications: rbes.get(row.id)?.join("|") ?? "", operational_relationships: flows.get(row.id)?.join("|") ?? "" })) as Array<Record<string, unknown>>;
  }
  return new NextResponse(toCsv(rows), { status: 200, headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="data-management-${tab}.csv"`, "Cache-Control": "no-store" } });
}
