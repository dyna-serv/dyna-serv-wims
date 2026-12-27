"use client";

import type { ReactNode } from "react";
import { FilterPopover } from "@/components/ui/FilterPopover";

/** Page-level filter popover used for dedicated controls such as date ranges. */
export function TableFiltersPopover({
  extraActiveCount = 0,
  onClearAll,
  label = "Filters",
  children,
}: {
  extraActiveCount?: number;
  onClearAll?: () => void;
  label?: string;
  children?: ReactNode;
}) {
  if (!children) return null;

  return (
    <FilterPopover activeCount={extraActiveCount} onClear={onClearAll} label={label}>
      {children}
    </FilterPopover>
  );
}
