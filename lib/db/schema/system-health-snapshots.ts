import { check, index, pgTable, text, timestamp, unique, uuid, integer } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const systemHealthSnapshots = pgTable("system_health_snapshots", {
  id: uuid("id").primaryKey().defaultRandom(),
  serviceKey: text("service_key").notNull(),
  environment: text("environment").notNull(),
  bucketStart: timestamp("bucket_start", { withTimezone: true }).notNull(),
  status: text("status").notNull(),
  findingCode: text("finding_code").notNull(),
  latencyMs: integer("latency_ms"),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  bucketUnique: unique("system_health_snapshots_bucket_unique").on(table.serviceKey, table.environment, table.bucketStart),
  latestIdx: index("system_health_snapshots_latest_idx").on(table.environment, table.serviceKey, table.observedAt),
  retentionIdx: index("system_health_snapshots_retention_idx").on(table.observedAt),
  bucketValid: check("system_health_snapshots_bucket_5m", sql`date_trunc('minute', ${table.bucketStart}) = ${table.bucketStart} AND extract(minute FROM ${table.bucketStart})::integer % 5 = 0`),
  serviceValid: check("system_health_snapshots_service_valid", sql`${table.serviceKey} IN ('wims_app', 'database')`),
  environmentValid: check("system_health_snapshots_environment_valid", sql`${table.environment} IN ('development', 'preview', 'staging', 'production')`),
  statusValid: check("system_health_snapshots_status_valid", sql`${table.status} IN ('ok', 'degraded', 'unavailable', 'unknown')`),
  findingValid: check("system_health_snapshots_finding_valid", sql`${table.findingCode} IN ('ready', 'configuration_missing', 'schema_incomplete', 'dependency_unreachable', 'check_failed', 'not_checked')`),
  latencyValid: check("system_health_snapshots_latency_valid", sql`${table.latencyMs} IS NULL OR ${table.latencyMs} BETWEEN 0 AND 30000`),
}));
