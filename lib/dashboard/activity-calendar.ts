import { sql, type SQL } from "drizzle-orm";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { requirePermission } from "@/lib/rbac/guard";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { getActivityCalendarMonthBounds } from "./activity-calendar-periods";

export type ActivityCalendarMovementCategory =
  | "receiving"
  | "putaway"
  | "pick"
  | "transfer"
  | "inventory_reconciliation";
export type ActivityCalendarPoint = {
  date: string;
  count: number;
  categories: Array<{ category: ActivityCalendarMovementCategory; count: number }>;
};
export type ActivityCalendarResult = {
  state: "ready" | "empty" | "unavailable" | "forbidden" | "unauthenticated";
  data: ActivityCalendarPoint[] | null;
  selectedDate: string | null;
};

type ActivityCalendarDatabase = {
  execute(query: SQL): Promise<Array<Record<string, string | number | null>>>;
};

const defaultRlsDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };

/** Read historical stock movement counts under the caller's RLS session. */
export async function getDashboardActivityCalendar(
  resolver: RequestAuthorizationResolver,
  requested: { year: number; month: number },
  now = new Date(),
  selectedDate?: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ActivityCalendarResult> {
  const permission = await requirePermission(resolver, "reporting.read");
  if (permission.kind === "unauthenticated") return { state: "unauthenticated", data: null, selectedDate: null };
  if (permission.kind !== "authorized") return { state: "forbidden", data: null, selectedDate: null };

  const bounds = getActivityCalendarMonthBounds(requested.year, requested.month, now);
  if (!bounds) return { state: "unavailable", data: null, selectedDate: null };

  const selectedDay = selectedDate ? new Date(`${selectedDate}T00:00:00.000Z`) : null;
  const nowManilaDate = new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const validSelectedDate = selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate)
    && selectedDay && !Number.isNaN(selectedDay.valueOf())
    && selectedDay.toISOString().slice(0, 10) === selectedDate
    && selectedDay.getUTCFullYear() === requested.year
    && selectedDay.getUTCMonth() + 1 === requested.month
    && selectedDate <= nowManilaDate
    ? selectedDate : null;

  try {
    const result = await withRlsTransaction(rlsDeps, async (tx, session) => {
      if (session.userId !== permission.context.userId || !tx.db) {
        throw new Error("Dashboard session changed.");
      }
      const db = tx.db as ActivityCalendarDatabase;
      const daily = await db.execute(sql`
        SELECT
          to_char(("created_at" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Manila')::date, 'YYYY-MM-DD') AS activity_date,
          "movement_type" AS category,
          COUNT(*)::integer AS count
        FROM "inventory_transactions"
        WHERE "created_at" >= (${bounds.start.toISOString()}::timestamptz AT TIME ZONE 'UTC')
          AND "created_at" < (${bounds.end.toISOString()}::timestamptz AT TIME ZONE 'UTC')
          AND "created_at" <= (${now.toISOString()}::timestamptz AT TIME ZONE 'UTC')
        group by ("created_at" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Manila')::date, "movement_type"
        order by ("created_at" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Manila')::date ASC, "movement_type" ASC
      `);
      return daily;
    });

    if (result.kind === "unauthenticated") return { state: "unauthenticated", data: null, selectedDate: null };
    const byDate = new Map<string, ActivityCalendarPoint>();
    for (const row of result.value) {
      const date = String(row.activity_date);
      const category = String(row.category) as ActivityCalendarMovementCategory;
      const count = Number(row.count);
      const point = byDate.get(date) ?? { date, count: 0, categories: [] };
      point.count += count;
      point.categories.push({ category, count });
      byDate.set(date, point);
    }
    const data = [...byDate.values()];
    return { state: data.length ? "ready" : "empty", data, selectedDate: validSelectedDate };
  } catch (error) {
    console.error("[dashboard activity calendar] source unavailable", error);
    return { state: "unavailable", data: null, selectedDate: null };
  }
}
