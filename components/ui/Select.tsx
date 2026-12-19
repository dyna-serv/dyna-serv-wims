"use client";

import React, { forwardRef } from "react";
import type { ChangeEventHandler, SelectHTMLAttributes } from "react";
import { SearchableSelect } from "./SearchableSelect";
import type { SearchableSelectProps } from "./SearchableSelect";

export interface SelectOption {
  value: string | number;
  label: string;
  disabled?: boolean;
}

export interface SelectProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size" | "multiple"> {
  label?: string;
  helperText?: string;
  error?: string;
  options?: SelectOption[];
  sizeVariant?: "sm" | "md" | "lg";
  surface?: "office" | "floor";
  onChange?: ChangeEventHandler<HTMLSelectElement>;
}

export const Select = forwardRef<HTMLInputElement, SelectProps>(
  (
    {
      label,
      helperText,
      error,
      options,
      sizeVariant = "md",
      surface = "office",
      className = "",
      children,
      ...props
    },
    ref,
  ) => (
    <SearchableSelect
      {...(props as unknown as SearchableSelectProps)}
      ref={ref}
      label={label}
      helperText={helperText}
      error={error}
      options={options?.map((option) => ({ ...option, value: String(option.value) }))}
      sizeVariant={sizeVariant}
      surface={surface}
      className={className}
    >
      {children}
    </SearchableSelect>
  ),
);

Select.displayName = "Select";
