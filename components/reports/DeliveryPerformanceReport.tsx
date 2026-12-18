"use client";

import { DeliveryPerformanceChart } from "@/components/dashboard/DeliveryPerformanceChart";
import type { DeliverySlaDatum } from "./types";
import Link from "next/link";

export function DeliveryPerformanceReport({ initialData }: { initialData?: DeliverySlaDatum[] }) {
  return <section className="flex h-full min-w-0 flex-col gap-2">
    <DeliveryPerformanceChart title="Delivery receipt conformance" unavailable={initialData === undefined} initialData={{
      chartData: (initialData ?? []).map((row) => ({ month: row.period, conformanceRate: row.conformanceRate })),
      miniMetrics: { slaTargetPct: 98 },
    }} />
    <Link href="/outgoing?tab=ledger" className="inline-flex min-h-11 self-start items-center font-semibold text-brand-navy underline underline-offset-4">Open outgoing ledger</Link>
  </section>;
}
