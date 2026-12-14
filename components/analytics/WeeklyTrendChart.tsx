"use client";

// Weekly transaction trend for the `/` office dashboard.
//
// Traceability:
//   specs/05-ui-shell-and-navigation/requirements.md R11.3 (Weekly
//     transaction line graph), R11.5 (no raw financial metrics on `/` — the
//     "sales" ($) series named in R11.3 is superseded by this session's
//     confirmed scope decision: 2 series only, outgoing quantity + CBM, no
//     pricing/billing backend exists yet).
//
// Reuses the recharts import/usage style already established by
// components/reporting/MonthlyFlowChart.tsx for consistency.

import {
  CartesianGrid,
  Bar,
  BarChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export type WeeklyTrendDatum = { period: string; qty: number; cbm: number };

export function WeeklyTrendChart({ data, format = "line" }: { data: WeeklyTrendDatum[]; format?: "line" | "bar" }) {
  return (
    <div className="h-56 min-h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        {format === "bar" ? (
          <BarChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--color-border)" />
            <XAxis dataKey="period" axisLine={false} tickLine={false} tick={{ fill: "var(--color-text-grey)", fontSize: 12, fontFamily: "Inter, Arial, sans-serif" }} />
            <YAxis yAxisId="qty" axisLine={false} tickLine={false} tick={{ fill: "var(--color-text-grey)", fontSize: 12, fontFamily: "Inter, Arial, sans-serif" }} />
            <YAxis yAxisId="cbm" orientation="right" axisLine={false} tickLine={false} tick={{ fill: "var(--color-text-grey)", fontSize: 12, fontFamily: "Inter, Arial, sans-serif" }} />
            <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid var(--color-border)", fontFamily: "Inter, Arial, sans-serif", fontSize: 14 }} />
            <Legend verticalAlign="top" align="right" height={28} wrapperStyle={{ fontFamily: "Inter, Arial, sans-serif", fontSize: 12, color: "var(--color-text-grey)" }} />
            <Bar yAxisId="qty" dataKey="qty" name="Outgoing quantity" fill="var(--color-brand-navy)" radius={[4, 4, 0, 0]} />
            <Bar yAxisId="cbm" dataKey="cbm" name="CBM" fill="var(--color-primary)" radius={[4, 4, 0, 0]} />
          </BarChart>
        ) : (
          <LineChart data={data} margin={{ top: 10, right: 8, left: -18, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-border)" />
          <XAxis
            dataKey="period"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--color-text-grey)", fontSize: 12, fontFamily: "Inter, Arial, sans-serif" }}
          />
          <YAxis
            yAxisId="qty"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--color-text-grey)", fontSize: 12, fontFamily: "Inter, Arial, sans-serif" }}
            width={34}
          />
          <YAxis
            yAxisId="cbm"
            orientation="right"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--color-text-grey)", fontSize: 12, fontFamily: "Inter, Arial, sans-serif" }}
            width={34}
          />
          <Tooltip
            cursor={{ stroke: "#E2E8F0" }}
            contentStyle={{ borderRadius: 8, border: "1px solid var(--color-border)", fontFamily: "Inter, Arial, sans-serif", fontSize: 14 }}
          />
          <Legend
            verticalAlign="top"
            align="right"
            height={28}
            wrapperStyle={{ fontFamily: "Inter, Arial, sans-serif", fontSize: 12, color: "var(--color-text-grey)" }}
          />
          <Line yAxisId="qty" type="monotone" dataKey="qty" name="Outgoing quantity" stroke="var(--color-brand-navy)" strokeWidth={2.5} dot={false} />
          <Line yAxisId="cbm" type="monotone" dataKey="cbm" name="CBM" stroke="var(--color-primary)" strokeWidth={2.5} dot={false} />
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
