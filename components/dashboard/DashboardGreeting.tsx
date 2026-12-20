"use client";

import { useEffect, useState } from "react";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

export function formatDashboardGreeting(firstName: string, timestamp: number, timezone = "Asia/Manila"): { greeting: string } {
  const hourPart = new Intl.DateTimeFormat("en-PH", {
    hour: "numeric",
    hourCycle: "h23",
    timeZone: timezone,
  }).formatToParts(timestamp).find((part) => part.type === "hour");
  const hour = Number(hourPart?.value ?? 0);
  const period = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  const name = firstName.trim() || "there";
  return { greeting: `Good ${period}, ${name}` };
}

export function DashboardGreeting({ firstName, initialTimestamp }: { firstName: string; initialTimestamp: string }) {
  const [timestamp, setTimestamp] = useState(() => Date.parse(initialTimestamp));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      const now = Date.now();
      setTimestamp(now);
      timer = setTimeout(update, 60_000 - (now % 60_000));
    };
    timer = setTimeout(update, 60_000 - (Date.now() % 60_000));
    return () => clearTimeout(timer);
  }, []);

  const { preferences, formatDateLong, formatTime } = useFormatSettings();
  const { greeting } = formatDashboardGreeting(firstName, timestamp, preferences.timezone);
  const dateTime = `${formatDateLong(timestamp, { weekday: true })} ${formatTime(timestamp)} · ${preferences.timezone}`;
  return (
    <header className="flex min-w-0 flex-col gap-1 px-1 py-1 sm:flex-row sm:items-end sm:justify-between" aria-label="Dashboard welcome">
      <h1 className="min-w-0 font-heading text-headline-sm font-semibold leading-7 text-on-surface">{greeting}</h1>
      <p className="shrink-0 font-body text-body-sm leading-5 text-text-grey"><time dateTime={new Date(timestamp).toISOString()}>{dateTime}</time></p>
    </header>
  );
}
