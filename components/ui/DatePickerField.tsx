"use client";

import { parseDate } from "@internationalized/date";
import type { CalendarDate } from "@internationalized/date";
import {
  Button as AriaButton,
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
  DateInput,
  DatePicker,
  DateSegment,
  Dialog,
  Heading,
  Popover,
} from "react-aria-components";
import { CalendarDays, ChevronLeft, ChevronRight } from "@/components/ui/icons";

export function DatePickerField({
  id,
  name,
  value,
  onChange,
  required = false,
  disabled = false,
  placeholder = "Choose date",
  labelId,
  surface = "office",
  min,
  max,
  compact = false,
  showCalendarButton = true,
}: {
  id: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  labelId?: string;
  min?: string;
  max?: string;
  compact?: boolean;
  showCalendarButton?: boolean;
  /** @deprecated React Aria Popover handles viewport placement automatically. */
  fitViewport?: boolean;
  surface?: "office" | "floor";
}) {
  let dateValue: CalendarDate | null = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    try { dateValue = parseDate(value); } catch { dateValue = null; }
  }
  const parseConstraint = (constraint?: string): CalendarDate | undefined => {
    if (!constraint || !/^\d{4}-\d{2}-\d{2}$/.test(constraint)) return undefined;
    try { return parseDate(constraint); } catch { return undefined; }
  };

  return (
    <DatePicker
      id={id}
      name={name}
      value={dateValue}
      onChange={(date) => onChange(date?.toString() ?? "")}
      isRequired={required}
      isDisabled={disabled}
      minValue={parseConstraint(min)}
      maxValue={parseConstraint(max)}
      granularity="day"
      aria-labelledby={labelId}
      aria-label={!labelId ? placeholder : undefined}
      className="relative min-w-0"
    >
      <div className={`flex min-w-0 items-center border border-border bg-surface focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 ${compact && surface === "office" ? "gap-1 rounded-lg px-2" : "gap-2 rounded-xl px-3"} ${surface === "floor" ? "min-h-14" : "min-h-11"}`}>
        <DateInput
          className={`flex min-w-0 flex-1 items-center gap-0.5 font-body ${compact && surface === "office" ? "text-[13px]" : "text-base"} text-text-primary outline-hidden`}
        >
          {(segment) => <DateSegment segment={segment} className="rounded-sm px-0.5 outline-hidden focus:bg-primary/10 focus:text-text-primary" />}
        </DateInput>
        {showCalendarButton && <AriaButton
          aria-label="Open calendar"
          className={`grid shrink-0 place-items-center rounded-lg text-text-secondary outline-hidden hover:bg-surface-light-grey focus-visible:ring-2 focus-visible:ring-primary ${surface === "floor" ? "min-h-14 min-w-14" : "min-h-11 min-w-11"}`}
        >
          <CalendarDays size={18} aria-hidden="true" />
        </AriaButton>}
      </div>
      {showCalendarButton && <Popover className="z-(--z-menu) mt-1 w-[min(24rem,calc(100vw-0.5rem))] max-w-[calc(100vw-0.5rem)] rounded-xl border border-border bg-surface p-1.5 shadow-elevation-2 sm:p-3">
        <Dialog aria-label={placeholder} className="outline-hidden">
          <Calendar className="w-full" aria-label={placeholder}>
            <header className="mb-2 flex items-center justify-between gap-2">
              <AriaButton slot="previous" aria-label="Previous month" className={`grid place-items-center rounded-lg text-text-primary hover:bg-surface-light-grey focus-visible:ring-2 focus-visible:ring-primary ${surface === "floor" ? "min-h-14 min-w-14" : "min-h-11 min-w-11"}`}>
                <ChevronLeft size={18} aria-hidden="true" />
              </AriaButton>
              <Heading className={`font-label font-semibold text-text-primary ${surface === "floor" ? "text-base" : "text-sm"}`} />
              <AriaButton slot="next" aria-label="Next month" className={`grid place-items-center rounded-lg text-text-primary hover:bg-surface-light-grey focus-visible:ring-2 focus-visible:ring-primary ${surface === "floor" ? "min-h-14 min-w-14" : "min-h-11 min-w-11"}`}>
                <ChevronRight size={18} aria-hidden="true" />
              </AriaButton>
            </header>
            <CalendarGrid className="w-full table-fixed border-separate border-spacing-0.5">
              <CalendarGridHeader>
                {(day) => <CalendarHeaderCell className={`pb-1 text-center font-label font-semibold text-text-secondary ${surface === "floor" ? "text-sm" : "text-xs"}`}>{day}</CalendarHeaderCell>}
              </CalendarGridHeader>
              <CalendarGridBody>
                {(date) => <CalendarCell date={date} className={`grid h-11 w-full cursor-default place-items-center rounded-lg font-body text-text-primary outline-hidden hover:bg-surface-light-grey focus-visible:ring-2 focus-visible:ring-primary selected:bg-primary selected:font-semibold selected:text-white disabled:text-text-secondary/50 ${surface === "floor" ? "text-base" : "text-sm"}`} />}
              </CalendarGridBody>
            </CalendarGrid>
          </Calendar>
        </Dialog>
      </Popover>}
    </DatePicker>
  );
}
