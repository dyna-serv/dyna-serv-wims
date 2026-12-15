"use client";

import { useId, useState } from "react";
import Link from "next/link";
import type { WrrItemOption } from "@/lib/db/queries/items";

interface CiplItemPickerProps {
  options: WrrItemOption[];
  value: string;
  organizationId: string;
  sourceCode: string;
  rowNumber?: number;
  onChange: (id: string) => void;
}

function optionLabel(item: WrrItemOption) {
  return [item.code, item.name, item.supplierItemCode, item.customerItemCode]
    .filter(Boolean).join(" · ");
}

export function CiplItemPicker({ options, value, organizationId, sourceCode, rowNumber, onChange }: CiplItemPickerProps) {
  const id = useId();
  const [search, setSearch] = useState("");
  const selected = options.find((item) => item.id === value);
  return (
    <div className="grid min-w-[13rem] gap-1">
      <label htmlFor={id} className="sr-only">{rowNumber ? `Master item for row ${rowNumber}` : "Search master items"}</label>
      <input
        id={id}
        type="text"
        list={`${id}-items`}
        autoComplete="off"
        value={selected ? optionLabel(selected) : search}
        placeholder="Search code or description"
        onChange={(event) => {
          const next = event.target.value;
          setSearch(next);
          const match = options.find((item) => optionLabel(item) === next);
          onChange(match?.id ?? "");
        }}
        className="min-h-11 w-full rounded border border-outline-variant/50 bg-surface-white px-2 py-1 text-on-surface focus-visible:ring-2 focus-visible:ring-primary"
      />
      <datalist id={`${id}-items`}>
        {options.map((item) => <option key={item.id} value={optionLabel(item)} />)}
      </datalist>
      {!selected && (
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
