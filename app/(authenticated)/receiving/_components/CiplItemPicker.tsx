"use client";

import { useId, useState } from "react";
import Link from "next/link";
import type { WrrItemOption } from "@/lib/db/queries/items";
import { AutosuggestSearchInput } from "@/components/ui/AutosuggestSearchInput";

interface CiplItemPickerProps {
  options: WrrItemOption[];
  value: string;
  organizationId: string;
  sourceCode: string;
  rowNumber?: number;
  showEnrollmentLink?: boolean;
  onChange: (id: string) => void;
}

function optionLabel(item: WrrItemOption) {
  return [...new Set([item.code, item.name, item.supplierItemCode, item.customerItemCode]
    .filter((value): value is string => Boolean(value)))].join(" · ");
}

export function CiplItemPicker({ options, value, organizationId, sourceCode, rowNumber, showEnrollmentLink = true, onChange }: CiplItemPickerProps) {
  const id = useId();
  const [search, setSearch] = useState("");
  const selected = options.find((item) => item.id === value);
  const suggestions = options.map((item) => ({
    id: item.id,
    label: optionLabel(item),
    description: item.name,
  }));
  return (
    <div className="grid min-w-[13rem] gap-1">
      <AutosuggestSearchInput
        id={id}
        aria-label={rowNumber ? `Master item for row ${rowNumber}` : "Search master items"}
        value={selected ? optionLabel(selected) : search}
        suggestions={suggestions}
        suggestionsLabel="Enrolled master items"
        emptySuggestionsText="No enrolled items match this code or description."
        placeholder="Search code or description"
        onSearch={(next) => {
          setSearch(next);
          const match = options.find((item) => optionLabel(item) === next);
          onChange(match?.id ?? "");
        }}
        onSuggestionSelect={(suggestion) => {
          const match = options.find((item) => item.id === suggestion.id);
          if (match) {
            setSearch("");
            onChange(match.id);
          }
        }}
        inputClassName="min-h-11 w-full rounded border border-outline-variant/50 bg-surface-white pl-10 pr-10 py-1 text-on-surface focus-visible:ring-2 focus-visible:ring-primary"
      />
      {showEnrollmentLink && !selected && (
        <Link
          href={`/master-data/items/new?organizationId=${encodeURIComponent(organizationId)}&code=${encodeURIComponent(search || sourceCode)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm font-semibold text-brand-navy underline"
        >
          Enroll item in Master Data (opens new tab)
        </Link>
      )}
    </div>
  );
}
