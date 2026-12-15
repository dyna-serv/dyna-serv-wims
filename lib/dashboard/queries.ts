import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { dashboardConfigurations } from "@/lib/db/schema";
import * as schema from "@/lib/db/schema";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import {
  DEFAULT_DASHBOARD_CONFIGURATION,
  parseDashboardConfiguration,
  type DashboardConfiguration,
} from "./config";
import { toEffectiveDashboardConfiguration } from "./persistence";
import { parseDashboardWorkspace, upgradeDashboardWorkspace, type DashboardWorkspace } from "./workspace";

export type EffectiveDashboardConfiguration = {
  configuration: DashboardConfiguration;
  isCustomized: boolean;
  updatedAt: string | null;
  workspace?: DashboardWorkspace;
};

export type DashboardConfigurationDbLike = PostgresJsDatabase<typeof schema>;

const defaultRlsDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };

function asIsoString(value: Date | string | null): string | null {
  if (value === null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date.toISOString();
}

/**
 * Reads the caller's configuration through the transaction-local RLS claim
 * wrapper. The user id comes from the validated session, never from the
 * browser payload.
 */
export async function getDashboardConfigurationForSession(
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<EffectiveDashboardConfiguration> {
  const result = await withRlsTransaction(rlsDeps, async (tx, session) => {
    const scopedDb = tx.db as DashboardConfigurationDbLike;
    const [row] = await scopedDb
      .select({
        title: dashboardConfigurations.title,
        description: dashboardConfigurations.description,
        widgets: dashboardConfigurations.widgets,
        workspace: dashboardConfigurations.workspace,
        schemaVersion: dashboardConfigurations.schemaVersion,
        isCustomized: dashboardConfigurations.isCustomized,
        updatedAt: dashboardConfigurations.updatedAt,
      })
      .from(dashboardConfigurations)
      .where(eq(dashboardConfigurations.userId, session.userId))
      .limit(1);
    return row ?? null;
  });

  if (result.kind === "unauthenticated" || result.value === null) {
    return { configuration: DEFAULT_DASHBOARD_CONFIGURATION, isCustomized: false, updatedAt: null };
  }

  const effective = toEffectiveDashboardConfiguration(result.value);
  const parsedWorkspace = parseDashboardWorkspace(result.value.workspace);
  const workspace = result.value.isCustomized && parsedWorkspace.success
    ? parsedWorkspace.data
    : upgradeDashboardWorkspace(effective.configuration);
  const configuration = workspace.layouts.find((layout) => layout.id === workspace.activeLayoutId)!.configuration;
  return {
    configuration,
    isCustomized: effective.isCustomized,
    updatedAt: asIsoString(effective.updatedAt),
    workspace,
  };
}

export function validateDashboardInput(input: unknown):
  | { ok: true; configuration: DashboardConfiguration }
  | { ok: false; error: string } {
  const parsed = parseDashboardConfiguration(input);
  if (!parsed.success) {
    return { ok: false, error: "Review the dashboard title, widget settings, and layout." };
  }
  return { ok: true, configuration: parsed.data };
}

export function dashboardRowMatchesRevision(
  row: { id: string; updatedAt: Date | string },
  expectedUpdatedAt: string | null,
): boolean {
  return Boolean(expectedUpdatedAt) && asIsoString(row.updatedAt) === expectedUpdatedAt;
}

export function dashboardConfigurationOwnerWhere(id: string, userId: string) {
  return and(eq(dashboardConfigurations.id, id), eq(dashboardConfigurations.userId, userId));
}
