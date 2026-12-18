const MAX_LATENCY_MS = 30_000;

type FindingCode = "ready" | "configuration_missing" | "schema_incomplete" | "dependency_unreachable" | "check_failed" | "not_checked";
export type Snapshot = { serviceKey: "wims_app" | "database"; status: "ok" | "degraded" | "unavailable"; findingCode: FindingCode; latencyMs: number | null };

export function mapHealthResponse(status: number, body: unknown, latencyMs: number): Snapshot[] {
  const latency = Number.isFinite(latencyMs) ? Math.max(0, Math.min(MAX_LATENCY_MS, Math.floor(latencyMs))) : null;
  if (!body || typeof body !== "object") return [{ serviceKey: "wims_app", status: "unavailable", findingCode: "check_failed", latencyMs: latency }];
  const data = body as Record<string, unknown>;
  if (status === 200 && data.status === "ok" && data.database === "reachable" && data.schema === "ready") {
    return [
      { serviceKey: "wims_app", status: "ok", findingCode: "ready", latencyMs: latency },
      { serviceKey: "database", status: "ok", findingCode: "ready", latencyMs: latency },
    ];
  }
  if (data.database === "missing_runtime_url") return [{ serviceKey: "wims_app", status: "degraded", findingCode: "configuration_missing", latencyMs: latency }];
  if (data.database === "schema_incomplete") return [{ serviceKey: "database", status: "degraded", findingCode: "schema_incomplete", latencyMs: latency }];
  if (data.database === "unreachable") return [{ serviceKey: "database", status: "unavailable", findingCode: "dependency_unreachable", latencyMs: latency }];
  return [{ serviceKey: "wims_app", status: "unavailable", findingCode: "check_failed", latencyMs: latency }];
}
