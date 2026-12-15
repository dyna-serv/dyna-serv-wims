"use client";

import Link from "next/link";
import { DeliveryPerformanceChart } from "@/components/dashboard/DeliveryPerformanceChart";
import type { DeliverySlaDatum } from "./types";

export function DeliveryPerformanceReport({ initialData }: { initialData?: DeliverySlaDatum[] }) {
  return <section className="flex h-full min-w-0 flex-col">
    <DeliveryPerformanceChart title="Delivery receipt conformance" unavailable={initialData === undefined} initialData={{
      chartData: (initialData ?? []).map((row) => ({ month: row.period, conformanceRate: row.conformanceRate })),
      miniMetrics: { slaTargetPct: 98 },
    }} />
    <Link href="/outgoing?tab=ledger" className="mt-2 self-start text-[14px] font-semibold text-brand-navy underline underline-offset-4">Open outgoing ledger</Link>
  </section>;
}
