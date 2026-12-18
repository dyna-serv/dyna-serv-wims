import "server-only";

import { asc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/lib/db/schema";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { resolveAssistantAuthorization, type AssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { locations } from "@/lib/db/schema/locations";
import type { ToolResult } from "./operational-tools";

type AppDb = PostgresJsDatabase<typeof schema>;
const RLS_DEPS = { getAuthenticatedSession, pool: rlsPool };
const TOOL = "get_location_status" as const;
const MAX_ROWS = 50;

type LocationFact = {
  label: string;
  zone: string;
  rack: string | null;
  level: string | null;
  position: string | null;
  type: string;
  activeState: "active" | "inactive";
  maxCbmCapacity: string | null;
};

export type LocationStatusResult = Omit<ToolResult, "tool" | "facts"> & {
  tool: typeof TOOL;
  facts: LocationFact[];
};

function canReadLocations(auth: AssistantAuthorization): boolean {
  return auth.context.grants.some((grant) => grant.resource === "locations" && grant.action === "read" && grant.scopeKind === "global");
}

/** Bounded location directory projection; capacity occupancy requires a separate stock-scoped source. */
export async function getLocationStatus(
  auth: AssistantAuthorization,
  input: { label?: string; zone?: string } = {},
): Promise<LocationStatusResult> {
  const asOf = new Date().toISOString();
  const unavailable = (): LocationStatusResult => ({ tool: TOOL, status: "not_available", asOf, facts: [], sourceLabel: "Locations" });
  if (!canReadLocations(auth)) return unavailable();

  const label = input.label?.trim();
  const zone = input.zone?.trim();
  if ((input.label !== undefined && (!label || label.length > 100)) || (input.zone !== undefined && (!zone || zone.length > 50))) return unavailable();

  const freshAuth = await resolveAssistantAuthorization();
  if (!freshAuth || freshAuth.context.userId !== auth.context.userId ||
    JSON.stringify(freshAuth.context.grants) !== JSON.stringify(auth.context.grants) ||
    JSON.stringify(freshAuth.context.partyScopes) !== JSON.stringify(auth.context.partyScopes) || !canReadLocations(freshAuth)) {
    throw new Error("Assistant authorization changed during this request.");
  }

  const result = await withRlsTransaction(RLS_DEPS, async (tx, session) => {
    if (session.userId !== auth.context.userId || !tx.db) throw new Error("Assistant session unavailable.");
    const db = tx.db as AppDb;
    const rows = await db.select({
      label: locations.label,
      zone: locations.zone,
      rack: locations.rack,
      level: locations.level,
      position: locations.position,
      type: locations.locationType,
      isActive: locations.isActive,
      maxCbmCapacity: locations.maxCbmCapacity,
    }).from(locations)
      .where(label ? eq(locations.label, label) : zone ? eq(locations.zone, zone) : undefined)
      .orderBy(asc(locations.zone), asc(locations.rack), asc(locations.level), asc(locations.position))
      .limit(MAX_ROWS + 1);
    return rows;
  });
  if (result.kind !== "ok") return unavailable();
  return {
    tool: TOOL,
    status: result.value.length ? "grounded" : "no_match",
    asOf,
    facts: result.value.slice(0, MAX_ROWS).map((row) => ({
      label: row.label ?? "Unlabeled",
      zone: row.zone,
      rack: row.rack,
      level: row.level,
      position: row.position,
      type: row.type,
      activeState: row.isActive ? "active" : "inactive",
      maxCbmCapacity: row.maxCbmCapacity,
    })),
    sourceLabel: "Locations",
    truncated: result.value.length > MAX_ROWS,
  };
}
