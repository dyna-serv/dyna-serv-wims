"use server";

import { createPageResolver } from "@/lib/auth/page-resolver";
import { getDashboardActivityCalendar } from "@/lib/dashboard/activity-calendar";

/** Load the caller-authorized historical activity summary for one month. */
export async function loadDashboardActivityCalendar(year: number, month: number, selectedDate?: string) {
  const resolver = await createPageResolver();
  return getDashboardActivityCalendar(resolver, { year, month }, new Date(), selectedDate);
}
