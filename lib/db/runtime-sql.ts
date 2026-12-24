import postgres, { type Sql } from "postgres";
import { normalizeDatabaseConnectionString } from "./connection-string";

const runtimeState = globalThis as typeof globalThis & { __wimsRuntimeSql?: Sql };

/** One bounded, warm-instance driver pool shared by Drizzle and RLS transactions. */
export function getRuntimeSql(): Sql {
  if (runtimeState.__wimsRuntimeSql) return runtimeState.__wimsRuntimeSql;

  const configured = [process.env.DATABASE_URL_RUNTIME, process.env.DATABASE_URL, process.env.POSTGRES_URL]
    .find((value) => Boolean(value?.trim()))?.trim();
  if (!configured) throw new Error("Database connection is not configured.");

  const serverless = process.env.VERCEL === "1" || process.env.NODE_ENV === "production";
  const useTransactionPooler = serverless || configured.includes(".pooler.supabase.com:5432");
  const connectionString = normalizeDatabaseConnectionString(configured, useTransactionPooler);
  runtimeState.__wimsRuntimeSql = postgres(connectionString, {
    prepare: false,
    connect_timeout: 4,
    idle_timeout: 20,
    max: serverless ? 5 : 10,
    ssl: connectionString.includes("supabase") ? "require" : undefined,
  });
  return runtimeState.__wimsRuntimeSql;
}
