"use client";

import { useId, useState } from "react";
import type { ChangeEvent, InputHTMLAttributes } from "react";
import { CalendarDays } from "@/components/ui/icons";
import { DatePickerField } from "@/components/ui/DatePickerField";

export interface FilterDateInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "size"> {
  label: string;
  compact?: boolean;
}

export function FilterDateInput({
  label,
  id,
  name,
  value,
  defaultValue,
  onChange,
  className = "",
  compact = false,
  disabled,
  required,
  min,
  max,
}: FilterDateInputProps) {
  const generatedId = useId();
  const inputId = id ?? `filter-date-${generatedId}`;
  const labelId = `${inputId}-label`;
  const [uncontrolledValue, setUncontrolledValue] = useState(String(defaultValue ?? ""));
  const currentValue = String(value ?? uncontrolledValue);

  function handleChange(nextValue: string) {
    if (value === undefined) setUncontrolledValue(nextValue);
    if (!onChange) return;
    const target = { value: nextValue, name: name ?? "" } as HTMLInputElement;
    onChange({ target, currentTarget: target } as ChangeEvent<HTMLInputElement>);
  }

  return (
    <div data-ui="filter-date-input" className={`group flex min-w-0 flex-col gap-1 ${className}`}>
      <span id={labelId} className="font-label text-xs font-bold uppercase tracking-[0.08em] text-text-secondary">
        <CalendarDays size={15} className="mr-1.5 inline-block align-[-2px]" aria-hidden="true" />{label}
      </span>
      <DatePickerField
        id={inputId}
        labelId={labelId}
        name={name ?? inputId}
        value={currentValue}
        onChange={handleChange}
        disabled={disabled}
        required={required}
        min={typeof min === "string" ? min : undefined}
        max={typeof max === "string" ? max : undefined}
        compact={compact}
      />
    </div>
  );
}
