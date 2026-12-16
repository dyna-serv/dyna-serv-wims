"use client";

import { SearchableSelect } from "@/components/ui/SearchableSelect";
import type { SearchableSelectProps } from "@/components/ui/SearchableSelect";

import { useRef } from "react";
import type { SelectHTMLAttributes } from "react";

type AutoSubmitSelectProps = SelectHTMLAttributes<HTMLSelectElement>;

/** Keeps server-rendered list filters bookmarkable while removing a separate Apply step. */
export function AutoSubmitSelect({ onChange, ...props }: AutoSubmitSelectProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <SearchableSelect
      {...(props as unknown as SearchableSelectProps)}
      ref={inputRef}
      onChange={(event) => {
        onChange?.(event);
        inputRef.current?.form?.requestSubmit();
      }}
    />
  );
}
