"use client";

import React, { useState } from "react";
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import type { FlowTypeFilter, MonthlyFlowDatum } from "./types";

interface FlowMovementChartProps {
  initialData?: Record<string, MonthlyFlowDatum[]>;
  format?: "bar" | "line" | "area";
  title?: string;
}

export function FlowMovementChart({ initialData, format = "line", title = "Monthly Flow Movement" }: FlowMovementChartProps) {
  const [activeFlow, setActiveFlow] = useState<FlowTypeFilter>("all");

  const defaultDataset: Record<string, MonthlyFlowDatum[]> = {
    all: [],
    vmi: [],
    trading: [],
    supplies: [],
  };

  const dataSource = initialData || defaultDataset;
  const data = dataSource[activeFlow] ?? dataSource.all ?? [];

  const flowTabs: Array<{ key: FlowTypeFilter; label: string }> = [
    { key: "all", label: "All Flows" },
    { key: "vmi", label: "VMI" },
    { key: "trading", label: "Trading" },
    { key: "supplies", label: "Supplies" },
  ];

  return (
    <div className="flex h-full min-w-0 flex-col rounded-2xl border border-border bg-surface-white p-4 shadow-elevation-1">
      {/* Header with Title & Inventory Model Filter Tabs */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-body text-[16px] leading-5 font-semibold text-on-surface">
              {title}
            </h2>
            <span className="rounded-full bg-surface-light-grey px-2.5 py-1 font-body text-[12px] leading-4 font-medium text-text-grey">
              Live Movement Ledger
            </span>
          </div>
          <p className="mt-1 font-body text-[14px] leading-5 text-text-grey">
            Inbound Receiving vs. Outbound Dispatch volumes from the live movement ledger
          </p>
        </div>

        {/* Filter Tabs */}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-light-grey p-1 font-label text-[14px] leading-5 font-semibold sm:flex">
          {flowTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveFlow(tab.key)}
              className={`min-h-11 rounded-lg px-2 py-2 text-center transition-all sm:px-2.5 sm:py-1 ${
                activeFlow === tab.key
                  ? "bg-white text-brand-navy font-bold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Legend & Summary indicators */}
      <div className="mt-3 flex items-center justify-between text-xs">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 font-label font-semibold text-slate-800">
            <span className="h-3 w-3 bg-[#002060]"></span>
            <span>Inbound Receiving</span>
          </div>
          <div className="flex items-center gap-1.5 font-label font-semibold text-slate-800">
            <span className="h-3 w-3 bg-[#2563EB]"></span>
            <span>Outbound Dispatch</span>
          </div>
        </div>
      </div>

      {/* Recharts Grouped Bar Chart */}
      <div className="mt-4 h-56 min-h-56 w-full min-w-0">
        {data.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 text-center font-body text-sm text-text-grey">
            No live movement data is available for this period.
          </div>
        ) : format === "line" ? (
          <ResponsiveContainer width="100%" height={224}>
            <LineChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "var(--color-text-grey)", fontSize: 12, fontFamily: "Inter, Arial, sans-serif" }} />
              <YAxis domain={[0, "auto"]} axisLine={false} tickLine={false} tick={{ fill: "var(--color-text-grey)", fontSize: 12, fontFamily: "Inter, Arial, sans-serif" }} />
              <Tooltip />
              <Line isAnimationActive={false} type="monotone" dataKey="inbound" name="Inbound Receiving" stroke="var(--color-brand-navy)" strokeWidth={2.5} dot={{ r: 3 }} />
              <Line isAnimationActive={false} type="monotone" dataKey="outbound" name="Outbound Dispatch" stroke="var(--color-primary)" strokeWidth={2.5} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        ) : format === "area" ? (
          <ResponsiveContainer width="100%" height={224}>
            <AreaChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "var(--color-text-grey)", fontSize: 12, fontFamily: "Inter, Arial, sans-serif" }} />
              <YAxis domain={[0, "auto"]} axisLine={false} tickLine={false} tick={{ fill: "var(--color-text-grey)", fontSize: 12, fontFamily: "Inter, Arial, sans-serif" }} />
              <Tooltip />
              <Area isAnimationActive={false} type="monotone" dataKey="inbound" name="Inbound Receiving" stroke="var(--color-brand-navy)" fill="var(--color-brand-navy)" fillOpacity={0.16} strokeWidth={2.5} />
              <Area isAnimationActive={false} type="monotone" dataKey="outbound" name="Outbound Dispatch" stroke="var(--color-primary)" fill="var(--color-primary)" fillOpacity={0.14} strokeWidth={2.5} />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <ResponsiveContainer width="100%" height={224}>
            <BarChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
            <XAxis
              dataKey="month"
              axisLine={false}
              tickLine={false}
              tick={{ fill: "var(--color-text-grey)", fontSize: 12, fontFamily: "Inter, Arial, sans-serif" }}
            />
            <YAxis
              domain={[0, "auto"]}
              axisLine={false}
              tickLine={false}
              tick={{ fill: "var(--color-text-grey)", fontSize: 12, fontFamily: "Inter, Arial, sans-serif" }}
            />
            <Tooltip
              cursor={{ fill: "var(--color-background)" }}
              content={({ active, payload, label }) => {
                if (active && payload && payload.length) {
                  const inboundVal = Number(payload[0]?.value ?? 0);
                  const outboundVal = Number(payload[1]?.value ?? 0);
                  const netFlux = inboundVal - outboundVal;

                  return (
                    <div className="rounded-xl border border-border bg-surface-white p-3 shadow-elevation-2 font-body text-[14px] leading-5">
                      <p className="font-bold text-brand-navy mb-1.5 border-b border-slate-100 pb-1">
                        {label} movement
                      </p>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-4">
                          <span className="flex items-center gap-1 text-slate-700">
                            <span className="h-2 w-2 rounded-full bg-[#002060]"></span>
                            Inbound Receiving:
                          </span>
                          <span className="font-mono font-bold text-slate-900">{inboundVal} units</span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="flex items-center gap-1 text-slate-700">
                            <span className="h-2 w-2 rounded-full bg-[#2563EB]"></span>
                            Outbound Dispatch:
                          </span>
                          <span className="font-mono font-bold text-slate-900">{outboundVal} units</span>
                        </div>
                        <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100 font-semibold">
                          <span className="text-text-grey">Net Flux:</span>
                          <span className={`font-mono ${netFlux >= 0 ? "text-emerald-700" : "text-amber-700"}`}>
                            {netFlux >= 0 ? `+${netFlux}` : netFlux} units
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                }
                return null;
              }}
            />
            <Bar isAnimationActive={false} dataKey="inbound" name="Inbound Receiving" fill="var(--color-brand-navy)" radius={[4, 4, 0, 0]} maxBarSize={32} />
            <Bar isAnimationActive={false} dataKey="outbound" name="Outbound Dispatch" fill="var(--color-primary)" radius={[4, 4, 0, 0]} maxBarSize={32} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
