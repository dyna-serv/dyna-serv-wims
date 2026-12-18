import "server-only";

import { sql } from "drizzle-orm";
import { resolveAssistantAuthorization, type AssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction } from "@/lib/db/rls-transaction";

const TOOL = "get_system_health" as const;
const SOURCE = "WIMS health checks";
const MAX_SERVICES = 2;
const STALE_AFTER_MS = 15 * 60 * 1000;
const RLS_DEPS = { getAuthenticatedSession, pool: rlsPool };
const HEALTH_ENVIRONMENTS = new Set(["development", "preview", "staging", "production"]);

export type SystemHealthFact = {
  serviceKey: "wims_app" | "database";
  status: "ok" | "degraded" | "unavailable" | "unknown" | "stale";
  findingCode: "ready" | "configuration_missing" | "schema_incomplete" | "dependency_unreachable" | "check_failed" | "not_checked";
  observedAt: string;
  latencyMs?: number;
};

export type SystemHealthResult = {
  tool: typeof TOOL;
  status: "grounded" | "not_available";
  asOf: string;
  facts: SystemHealthFact[];
  sourceLabel: typeof SOURCE;
};

type HealthRow = {
  service_key: unknown;
  status: unknown;
  finding_code: unknown;
  observed_at: unknown;
  latency_ms: unknown;
};

function canRead(auth: AssistantAuthorization): boolean {
  return auth.context.grants.some((grant) => grant.resource === "diagnostics" &&
    grant.action === "read" && grant.scopeKind === "global");
}

function unavailable(asOf: string): SystemHealthResult {
  return { tool: TOOL, status: "not_available", asOf, facts: [], sourceLabel: SOURCE };
}

function mapRow(row: HealthRow): SystemHealthFact | null {
  const serviceKey = row.service_key;
  const status = row.status;
  const findingCode = row.finding_code;
  const observedAt = row.observed_at instanceof Date ? row.observed_at.toISOString() :
    typeof row.observed_at === "string" ? new Date(row.observed_at).toISOString() : null;
  if (!observedAt || !Number.isFinite(Date.parse(observedAt)) ||
    (serviceKey !== "wims_app" && serviceKey !== "database") ||
    !["ok", "degraded", "unavailable", "unknown"].includes(String(status)) ||
    !["ready", "configuration_missing", "schema_incomplete", "dependency_unreachable", "check_failed", "not_checked"].includes(String(findingCode))) return null;
  const latency = row.latency_ms == null ? undefined : Number(row.latency_ms);
  if (latency !== undefined && (!Number.isInteger(latency) || latency < 0 || latency > 30000)) return null;
  const stale = Date.now() - Date.parse(observedAt) > STALE_AFTER_MS;
  return {
    serviceKey,
    status: stale ? "stale" : status as SystemHealthFact["status"],
    findingCode: findingCode as SystemHealthFact["findingCode"],
    observedAt,
    ...(latency === undefined ? {} : { latencyMs: latency }),
  };
}

/** Read the current environment's bounded health projection under user-bound RLS. */
export async function getSystemHealth(auth: AssistantAuthorization): Promise<SystemHealthResult> {
  const asOf = new Date().toISOString();
  if (!canRead(auth) || !auth.allowedTools.includes(TOOL)) return unavailable(asOf);
  const environment = process.env.WIMS_ENVIRONMENT;
  if (!environment || !HEALTH_ENVIRONMENTS.has(environment)) return unavailable(asOf);

  const freshAuth = await resolveAssistantAuthorization();
  if (!freshAuth || freshAuth.context.userId !== auth.context.userId || !canRead(freshAuth) ||
    JSON.stringify(freshAuth.context.grants) !== JSON.stringify(auth.context.grants)) {
    return unavailable(asOf);
  }

  try {
    const query = await withRlsTransaction(RLS_DEPS, async (tx, session) => {
      if (session.userId !== auth.context.userId || !tx.db) throw new Error("Assistant session unavailable.");
      const db = tx.db as { execute: (query: unknown) => Promise<unknown> };
      return db.execute(sql`select distinct on (service_key)
          service_key, status, finding_code, observed_at, latency_ms
        from public.system_health_snapshots
        where environment = ${environment}
          and observed_at >= now() - interval '24 hours'
        order by service_key, observed_at desc`);
    });
    if (query.kind !== "ok") return unavailable(asOf);
    const result = query.value as { rows?: HealthRow[] } | HealthRow[];
    const rows = Array.isArray(result) ? result : result.rows ?? [];
    const byService = new Map<string, SystemHealthFact>();
    for (const row of rows) {
      const fact = mapRow(row);
      if (fact && !byService.has(fact.serviceKey)) byService.set(fact.serviceKey, fact);
    }
    const facts = [...byService.values()].slice(0, MAX_SERVICES);
    return { tool: TOOL, status: facts.length ? "grounded" : "not_available", asOf, facts, sourceLabel: SOURCE };
  } catch {
    return unavailable(asOf);
  }
}
