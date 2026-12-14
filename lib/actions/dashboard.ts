"use server";

import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { revalidatePath } from "next/cache";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import * as schema from "@/lib/db/schema";
import { requirePermission } from "@/lib/rbac/guard";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getRequiredWidgetCapabilities } from "@/lib/dashboard/authorization";
import { dashboardConfigurations } from "@/lib/db/schema";
import {
  DEFAULT_DASHBOARD_CONFIGURATION,
  parseDashboardConfiguration,
  type DashboardConfiguration,
} from "@/lib/dashboard/config";

const defaultRlsDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
type DashboardDatabase = PostgresJsDatabase<typeof schema>;

type DashboardActionResult =
  | { ok: true; configuration: DashboardConfiguration; updatedAt: string }
  | { ok: false; error: "forbidden" | "invalid" | "conflict" | "unavailable" };

function iso(value: Date): string {
  return value.toISOString();
}

function isExpectedRevision(value: Date | string, expected: string | null): boolean {
  if (!expected) return false;
  const current = value instanceof Date ? value : new Date(value);
  const expectedDate = new Date(expected);
  return !Number.isNaN(current.valueOf()) && !Number.isNaN(expectedDate.valueOf()) && current.toISOString() === expectedDate.toISOString();
}

async function authorizeDashboardCustomization() {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "dashboard.customize");
  return { resolver, permission };
}

async function authorizeDashboardConfiguration(configuration: DashboardConfiguration) {
  const { resolver, permission: customization } = await authorizeDashboardCustomization();
  if (customization.kind !== "authorized") return customization;

  // The widget picker is a convenience filter, not an authorization
  // boundary. Recheck every requested widget on the server before storing
  // the user's configuration.
  const widgetPermissions = await Promise.all(
    getRequiredWidgetCapabilities(configuration).map((capability) =>
      requirePermission(resolver, capability),
    ),
  );
  if (widgetPermissions.some((permission) => permission.kind !== "authorized")) {
    return { kind: "forbidden" as const, reason: "missing_grant" as const };
  }
  return customization;
}

export async function saveDashboardConfiguration(
  input: unknown,
  expectedUpdatedAt: string | null,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<DashboardActionResult> {
  const parsed = parseDashboardConfiguration(input);
  if (!parsed.success) return { ok: false, error: "invalid" };

  const permission = await authorizeDashboardConfiguration(parsed.data);
  if (permission.kind !== "authorized") return { ok: false, error: "forbidden" };

  const result = await withRlsTransaction(rlsDeps, async (tx, session) => {
    const scopedDb = tx.db as DashboardDatabase;
    const [existing] = await scopedDb
      .select({ id: dashboardConfigurations.id, updatedAt: dashboardConfigurations.updatedAt })
      .from(dashboardConfigurations)
      .where(eq(dashboardConfigurations.userId, session.userId))
      .limit(1);

    if (!existing && expectedUpdatedAt !== null) {
      return { ok: false as const, error: "conflict" as const };
    }
    if (existing && !isExpectedRevision(existing.updatedAt, expectedUpdatedAt)) {
      return { ok: false as const, error: "conflict" as const };
    }

    const updatedAt = new Date();
    if (existing) {
      const rows = await scopedDb
        .update(dashboardConfigurations)
        .set({
          title: parsed.data.title,
          description: parsed.data.description,
          widgets: parsed.data.widgets,
          schemaVersion: parsed.data.schemaVersion,
          isCustomized: true,
          updatedAt,
        })
        .where(and(eq(dashboardConfigurations.id, existing.id), eq(dashboardConfigurations.userId, session.userId)))
        .returning({ updatedAt: dashboardConfigurations.updatedAt });
      if (!rows[0]) return { ok: false as const, error: "conflict" as const };
    } else {
      await scopedDb.insert(dashboardConfigurations).values({
        userId: session.userId,
        title: parsed.data.title,
        description: parsed.data.description,
        widgets: parsed.data.widgets,
        schemaVersion: parsed.data.schemaVersion,
        isCustomized: true,
        updatedAt,
      });
    }

    return { ok: true as const, configuration: parsed.data, updatedAt: iso(updatedAt) };
  });

  if (result.kind === "unauthenticated") return { ok: false, error: "forbidden" };
  if (!result.value.ok) return result.value;
  revalidatePath("/");
  return result.value;
}

export async function resetDashboardConfiguration(
  expectedUpdatedAt: string | null,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<DashboardActionResult> {
  const { permission } = await authorizeDashboardCustomization();
  if (permission.kind !== "authorized") return { ok: false, error: "forbidden" };

  const result = await withRlsTransaction(rlsDeps, async (tx, session) => {
    const scopedDb = tx.db as DashboardDatabase;
    const [existing] = await scopedDb
      .select({ id: dashboardConfigurations.id, updatedAt: dashboardConfigurations.updatedAt })
      .from(dashboardConfigurations)
      .where(eq(dashboardConfigurations.userId, session.userId))
      .limit(1);
    if (existing && !isExpectedRevision(existing.updatedAt, expectedUpdatedAt)) {
      return { ok: false as const, error: "conflict" as const };
    }

    const updatedAt = new Date();
    if (existing) {
      await scopedDb.update(dashboardConfigurations).set({
        title: DEFAULT_DASHBOARD_CONFIGURATION.title,
        description: DEFAULT_DASHBOARD_CONFIGURATION.description,
        widgets: DEFAULT_DASHBOARD_CONFIGURATION.widgets,
        schemaVersion: DEFAULT_DASHBOARD_CONFIGURATION.schemaVersion,
        isCustomized: false,
        updatedAt,
      }).where(and(eq(dashboardConfigurations.id, existing.id), eq(dashboardConfigurations.userId, session.userId)));
    } else {
      await scopedDb.insert(dashboardConfigurations).values({
        userId: session.userId,
        title: DEFAULT_DASHBOARD_CONFIGURATION.title,
        description: DEFAULT_DASHBOARD_CONFIGURATION.description,
        widgets: DEFAULT_DASHBOARD_CONFIGURATION.widgets,
        schemaVersion: DEFAULT_DASHBOARD_CONFIGURATION.schemaVersion,
        isCustomized: false,
        updatedAt,
      });
    }
    return { ok: true as const, configuration: DEFAULT_DASHBOARD_CONFIGURATION, updatedAt: iso(updatedAt) };
  });

  if (result.kind === "unauthenticated") return { ok: false, error: "forbidden" };
  if (!result.value.ok) return result.value;
  revalidatePath("/");
  return result.value;
}

