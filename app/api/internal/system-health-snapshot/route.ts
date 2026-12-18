import { timingSafeEqual } from "node:crypto";
import postgres from "postgres";
import { GET as getPublicHealth } from "@/app/api/health/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SECRET_HEADER = "x-system-health-snapshot-secret";
const ENVIRONMENTS = new Set(["development", "preview", "staging", "production"]);

function sameSecret(provided: string | null, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function databaseFinding(payload: Record<string, unknown>): "ready" | "configuration_missing" | "schema_incomplete" | "dependency_unreachable" | "check_failed" {
  if (payload.status === "ok") return "ready";
  if (payload.database === "missing_runtime_url") return "configuration_missing";
  if (payload.database === "schema_incomplete") return "schema_incomplete";
  if (payload.database === "unreachable") return "dependency_unreachable";
  return "check_failed";
}

export async function POST(request: Request): Promise<Response> {
  if (!sameSecret(request.headers.get(SECRET_HEADER), process.env.SYSTEM_HEALTH_SNAPSHOT_SHARED_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const environment = process.env.WIMS_ENVIRONMENT;
  const databaseUrl = process.env.SYSTEM_HEALTH_SNAPSHOT_DATABASE_URL;
  if (!environment || !ENVIRONMENTS.has(environment) || !databaseUrl) {
    return Response.json({ error: "Health snapshot collection is not configured" }, { status: 503 });
  }

  const observedAt = new Date().toISOString();
  const startedAt = Date.now();
  let payload: Record<string, unknown> = {};
  let healthStatus = 503;
  try {
    const healthResponse = await getPublicHealth();
    healthStatus = healthResponse.status;
    payload = await healthResponse.json() as Record<string, unknown>;
  } catch {
    payload = { status: "not_ready", database: "unreachable" };
  }

  const finding = databaseFinding(payload);
  const databaseState = healthStatus === 200 && finding === "ready"
    ? { status: "ok" as const, finding: "ready" as const }
    : { status: "degraded" as const, finding };
  const latencyMs = Math.max(0, Math.min(30_000, Date.now() - startedAt));
  const connection = postgres(databaseUrl, { max: 1, prepare: false, connect_timeout: 5, idle_timeout: 5 });
  try {
    await connection`select health_internal.record_system_health_snapshot(
      ${"wims_app"}, ${environment}, ${"ok"}, ${"ready"}, ${null}
    )`;
    await connection`select health_internal.record_system_health_snapshot(
      ${"database"}, ${environment}, ${databaseState.status}, ${databaseState.finding}, ${latencyMs}
    )`;
  } catch {
    console.error("[system-health-snapshot] Snapshot write failed", { environment });
    return Response.json({ error: "Health snapshot could not be recorded" }, { status: 503 });
  } finally {
    await connection.end({ timeout: 2 }).catch(() => undefined);
  }

  return Response.json({ recorded: true, observedAt });
}
