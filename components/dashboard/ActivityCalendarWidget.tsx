"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "@/components/ui/icons";
import { loadDashboardActivityCalendar } from "@/lib/actions/dashboard-activity-calendar";
import type { ActivityCalendarMovementCategory, ActivityCalendarResult } from "@/lib/dashboard/activity-calendar";
import { useConnectivityStatus } from "@/lib/shell/use-connectivity";

type Month = { year: number; month: number };
type ActivityDay = { date: string; count: number; categories: Array<{ category: ActivityCalendarMovementCategory; count: number }> };

function currentManilaMonth(): Month {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "numeric",
  }).formatToParts(new Date());
  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value),
  };
}

function shiftMonth({ year, month }: Month, offset: number): Month {
  const shifted = new Date(Date.UTC(year, month - 1 + offset, 1));
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1 };
}

function monthLabel(month: Month): string {
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(month.year, month.month - 1, 1)));
}

function dayLabel(dateKey: string): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year!, month! - 1, day!)));
}

function dayKey(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function dateGrid(month: Month): Array<string | null> {
  const firstWeekday = new Date(Date.UTC(month.year, month.month - 1, 1)).getUTCDay();
  const mondayOffset = (firstWeekday + 6) % 7;
  const daysInMonth = new Date(Date.UTC(month.year, month.month, 0)).getUTCDate();
  const cells: Array<string | null> = [
    ...Array.from({ length: mondayOffset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => dayKey(month.year, month.month, index + 1)),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function todayManilaKey(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "00";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function stateMessage(state: ActivityCalendarResult["state"] | "loading" | "offline" | "checking"): string {
  switch (state) {
    case "checking": return "Checking your connection…";
    case "offline": return "You're offline. Activity Calendar data is unavailable. Reconnect and try again.";
    case "loading": return "Loading recorded activity…";
    case "empty": return "No recorded inventory movements were found for this month.";
    case "forbidden": return "Activity Calendar isn't available for your account.";
    case "unauthenticated": return "Your session is no longer available. Refresh the dashboard to try again.";
    case "unavailable": return "Activity Calendar data is unavailable right now. Refresh the dashboard to try again.";
    case "ready": return "";
  }
}

function categoryLabel(category: ActivityCalendarMovementCategory): string {
  switch (category) {
    case "receiving": return "Receiving";
    case "putaway": return "Putaway";
    case "pick": return "Pick";
    case "transfer": return "Transfer";
    case "inventory_reconciliation": return "Inventory reconciliation";
  }
}

export function ActivityCalendarWidget({ title = "Activity Calendar", compact = false }: { title?: string; compact?: boolean }) {
  const id = useId();
  const connectivity = useConnectivityStatus();
  const [month, setMonth] = useState<Month>(currentManilaMonth);
  const [selectedDate, setSelectedDate] = useState(todayManilaKey);
  const [result, setResult] = useState<ActivityCalendarResult | null>(null);
  const [hasEnteredViewport, setHasEnteredViewport] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const containerRef = useRef<HTMLElement | null>(null);
  const currentMonth = currentManilaMonth();
  const isCurrentMonth = month.year === currentMonth.year && month.month === currentMonth.month;
  const canGoForward = month.year < currentMonth.year || (month.year === currentMonth.year && month.month < currentMonth.month);
  const label = monthLabel(month);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) {
      setHasEnteredViewport(true);
      return;
    }
    if (!("IntersectionObserver" in window)) {
      setHasEnteredViewport(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setHasEnteredViewport(true);
        observer.disconnect();
      }
    }, { rootMargin: "200px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!hasEnteredViewport) return;
    if (connectivity === "checking" || connectivity === "offline") return;

    let current = true;
    setResult(null);
    void loadDashboardActivityCalendar(month.year, month.month)
      .then((next) => { if (current) setResult(next); })
      .catch(() => { if (current) setResult({ state: "unavailable", data: null, selectedDate: null }); });
    return () => { current = false; };
  }, [connectivity, hasEnteredViewport, month.month, month.year, retryKey]);

  const counts = useMemo(() => new Map(
    ((result?.state === "ready" || result?.state === "empty") ? result.data ?? [] : [])
      .map((entry: ActivityDay) => [entry.date, entry]),
  ), [result?.data, result?.state]);
  const cells = useMemo(() => dateGrid(month), [month]);
  const selectedActivity = counts.get(selectedDate);
  const selectedCount = result?.state === "ready" ? selectedActivity?.count ?? 0 : null;
  const effectiveState: ActivityCalendarResult["state"] | "loading" | "offline" | "checking" = connectivity === "checking"
    ? "checking"
    : connectivity === "offline"
      ? "offline"
      : result?.state ?? "loading";

  const moveMonth = (offset: number) => {
    const next = shiftMonth(month, offset);
    setMonth(next);
    setSelectedDate(next.year === currentMonth.year && next.month === currentMonth.month
      ? todayManilaKey()
      : dayKey(next.year, next.month, 1));
  };

  const selectDate = (date: string) => {
    setSelectedDate(date);
  };

  return (
    <section ref={containerRef} data-dashboard-widget="activity-calendar" data-testid="activity-calendar-widget" aria-labelledby={`${id}-title`} className={`min-w-0 rounded-xl border border-border bg-surface-white shadow-elevation-1 ${compact ? "flex h-full flex-col p-3" : "p-3"}`}>
      <div className={`flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-border ${compact ? "pb-1" : "pb-2"}`}>
        <h2 id={`${id}-title`} className="flex min-w-0 items-center gap-2 font-body text-[16px] font-semibold leading-5 text-on-surface">
          <Calendar size={18} className="shrink-0 text-brand-navy" aria-hidden="true" />
          <span>{title}</span>
        </h2>
        <div className="flex items-center gap-1" aria-label="Activity calendar month navigation">
          <button type="button" onClick={() => moveMonth(-1)} aria-label={`Previous month: ${monthLabel(shiftMonth(month, -1))}`} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border text-on-surface hover:bg-surface-light-grey focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy">
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <span aria-live="polite" className="min-w-36 px-2 text-center font-body text-[14px] font-semibold leading-5 text-on-surface">{label}</span>
          <button type="button" onClick={() => moveMonth(1)} disabled={!canGoForward} aria-label={canGoForward ? `Next month: ${monthLabel(shiftMonth(month, 1))}` : "Latest available month"} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border text-on-surface hover:bg-surface-light-grey focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy disabled:cursor-not-allowed disabled:text-text-grey disabled:hover:bg-transparent">
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      </div>

      <p className={`font-body leading-4 text-text-grey ${compact ? "sr-only" : "mt-2 text-[14px] leading-5"}`}>Recorded inventory movements by day · Manila time</p>

      {(effectiveState !== "ready" && effectiveState !== "empty") && (
        <div className="mt-3 rounded-lg bg-surface-light-grey px-3 py-3" role={effectiveState === "unavailable" || effectiveState === "forbidden" || effectiveState === "unauthenticated" || effectiveState === "offline" ? "alert" : "status"}>
          <p className="font-body text-[14px] leading-5 text-text-grey">{stateMessage(effectiveState)}</p>
          {effectiveState === "unavailable" && <button type="button" onClick={() => setRetryKey((key) => key + 1)} className="mt-2 min-h-11 rounded-lg border border-border bg-surface-white px-3 font-body text-[14px] font-semibold text-brand-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy">Retry</button>}
        </div>
      )}

      {(effectiveState === "ready" || effectiveState === "empty") && (
        <>
          <div className={`${compact ? "mt-1 gap-x-0 gap-y-0" : "mt-2 gap-x-1 gap-y-0.5"} hidden grid-cols-7 min-[360px]:grid`} role="group" aria-label={`Days in ${label}`}>
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((weekday) => (
              <span key={weekday} className={`flex items-center justify-center font-body font-semibold leading-4 text-text-grey ${compact ? "min-h-5 text-[10px]" : "min-h-6 text-[12px]"}`} aria-hidden="true">{weekday}</span>
            ))}
            {cells.map((date, index) => {
              if (!date) return <span key={`blank-${index}`} aria-hidden="true" />;
              const count = counts.get(date)?.count ?? 0;
              const day = Number(date.slice(-2));
              const isSelected = selectedDate === date;
              const isFutureDate = date > todayManilaKey();
              return (
                <button key={date} type="button" disabled={isFutureDate} aria-pressed={isSelected} aria-current={date === todayManilaKey() ? "date" : undefined}
                  aria-label={`${dayLabel(date)}. ${count} recorded ${count === 1 ? "movement" : "movements"}.`}
                  onClick={() => selectDate(date)}
                  className={`flex min-h-9 min-w-0 flex-col items-center justify-center rounded-md border px-0.5 font-body tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy disabled:cursor-not-allowed disabled:opacity-40 ${compact ? "text-[12px] leading-4" : "rounded-lg text-[14px] leading-5"} ${isSelected ? "border-brand-navy bg-brand-navy font-semibold text-white" : "border-transparent text-on-surface hover:border-border hover:bg-surface-light-grey"}`}>
                  <span>{day}</span>
                  <span className={`text-[12px] leading-4 ${isSelected ? "text-white" : count > 0 ? "font-semibold text-brand-navy" : "text-text-grey"}`}>{count > 0 ? count : "·"}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-2 max-h-64 space-y-0.5 overflow-y-auto min-[360px]:hidden" role="group" aria-label={`Days in ${label}`}>
            {cells.filter((date): date is string => date !== null).map((date) => {
              const count = counts.get(date)?.count ?? 0;
              const isSelected = selectedDate === date;
              const isFutureDate = date > todayManilaKey();
              return <button key={`list-${date}`} type="button" disabled={isFutureDate} aria-pressed={isSelected} aria-current={date === todayManilaKey() ? "date" : undefined}
                aria-label={`${dayLabel(date)}. ${count} recorded ${count === 1 ? "movement" : "movements"}.`}
                onClick={() => selectDate(date)}
                className={`flex min-h-10 w-full items-center justify-between gap-3 rounded-lg border px-3 text-left font-body text-[14px] leading-5 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy disabled:cursor-not-allowed disabled:opacity-40 ${isSelected ? "border-brand-navy bg-brand-navy font-semibold text-white" : "border-transparent text-on-surface hover:border-border hover:bg-surface-light-grey"}`}>
                <span>{dayLabel(date)}</span><span className={`shrink-0 text-[12px] leading-4 ${isSelected ? "text-white" : "text-text-grey"}`}>{count ? `${count} movements` : "No movements"}</span>
              </button>;
            })}
          </div>
          <section aria-labelledby={`${id}-selected-day`} className={`rounded-lg bg-surface-light-grey ${compact ? "mt-auto px-2 py-2" : "mt-1 px-2 py-2"}`}>
            <h3 id={`${id}-selected-day`} className={`font-body font-semibold leading-5 text-on-surface ${compact ? "text-[12px]" : "text-[14px]"}`}>{dayLabel(selectedDate)}</h3>
            <p aria-live="polite" className={`font-body leading-4 text-text-grey ${compact ? "text-[12px]" : "mt-1 text-[14px] leading-5"}`}>
              {effectiveState === "empty" ? "No recorded inventory movements were found for this month." : selectedCount === 0 ? "No recorded inventory movements on this date." : `${selectedCount ?? 0} recorded inventory ${selectedCount === 1 ? "movement" : "movements"}.`}
            </p>
            {effectiveState !== "empty" && (selectedActivity?.categories.length ?? 0) > 0 && <div className={`border-t border-border ${compact ? "mt-1 pt-1" : "mt-2 pt-2"}`}>
              <h4 className={`font-body font-semibold leading-4 text-on-surface ${compact ? "sr-only" : "text-[14px] leading-5"}`}>Activity by movement type</h4>
              <ul className={`mt-1 divide-border ${compact ? "flex flex-wrap gap-x-3 text-[12px] leading-4" : "divide-y"}`} aria-label={`Activity for ${dayLabel(selectedDate)}`}>
                {selectedActivity?.categories.map(({ category, count }) => <li key={category} className={`flex items-center justify-between gap-1 font-body text-on-surface ${compact ? "py-0" : "min-h-9 gap-3 py-1 text-[14px] leading-5"}`}><span>{categoryLabel(category)}</span><span className="shrink-0 tabular-nums font-semibold">{count}</span></li>)}
              </ul>
            </div>}
          </section>
        </>
      )}

      {isCurrentMonth && <p className="sr-only">This calendar shows historical recorded activity only. Future dates are unavailable.</p>}
    </section>
  );
}
