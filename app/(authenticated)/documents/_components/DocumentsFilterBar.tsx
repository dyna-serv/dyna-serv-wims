"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { X } from "@/components/ui/icons";
import { useCallback, useTransition } from "react";
import { FilterDateInput, FilterSearchInput, FilterSelect } from "@/components/ui";

export interface FilterPartyOption {
  id: string;
  name: string;
  code: string;
}

export function useDocumentsArchiveSearch() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();
  const searchValue = searchParams.get("q") ?? "";
  const onSearchValueChange = useCallback((value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value.trim()) params.set("q", value);
    else params.delete("q");
    params.delete("page");
    startTransition(() => router.replace(`${pathname}?${params.toString()}`));
  }, [pathname, router, searchParams]);

  return { searchValue, onSearchValueChange };
}

interface DocumentsFilterBarProps {
  organizations: FilterPartyOption[];
  activeTab: string;
  showOrganizationFilter: boolean;
  showSearch?: boolean;
}

export function DocumentsFilterBar({
  organizations,
  activeTab,
  showOrganizationFilter,
  showSearch = false,
}: DocumentsFilterBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();
  const { searchValue: currentSearch, onSearchValueChange: updateSearch } = useDocumentsArchiveSearch();

  const currentParty = searchParams.get("partyId") ?? "";
  const currentFrom = searchParams.get("from") ?? "";
  const currentTo = searchParams.get("to") ?? "";

  const updateParam = useCallback(
    (name: string, value: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value && value.trim().length > 0) {
        params.set(name, value);
      } else {
        params.delete(name);
      }
      params.delete("page"); // reset pagination on filter change
      startTransition(() => {
        router.push(`${pathname}?${params.toString()}`);
      });
    },
    [pathname, router, searchParams],
  );

  const clearAllFilters = useCallback(() => {
    const params = new URLSearchParams();
    params.set("tab", activeTab);
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`);
    });
  }, [activeTab, pathname, router]);

  // When records are present, DataTable owns the quick-search reset action.
  // Keep a reset here for the empty-result toolbar where DataTable is not rendered.
  const hasActiveFilters = Boolean(currentParty || currentFrom || currentTo || (showSearch && currentSearch));
  const desktopGrid = showOrganizationFilter
    ? "xl:grid-cols-[minmax(260px,1fr)_minmax(320px,1.25fr)_minmax(230px,.9fr)_minmax(230px,.9fr)_auto]"
    : "xl:grid-cols-[minmax(320px,1.3fr)_minmax(230px,.9fr)_minmax(230px,.9fr)_auto]";

  return (
    <div className={`grid w-full min-w-0 grid-cols-1 items-center gap-2 sm:grid-cols-2 ${desktopGrid}`}>
      {showSearch && (
        <div className="min-w-0 sm:col-span-2 xl:col-span-1">
          <FilterSearchInput
            aria-label="Search documents, references, lots, or organizations"
            placeholder="Search documents, references, lots, or organizations"
            value={currentSearch}
            onChange={(event) => updateSearch(event.target.value)}
            onClear={() => updateSearch("")}
            suggestions={organizations.slice(0, 20).map((organization) => ({
              id: organization.id,
              label: organization.name,
              description: organization.code,
            }))}
          />
        </div>
      )}
      {/* Organization dropdown — only where the active document type has
          a meaningful organization relationship and the user is not
          already restricted to one organization by RBAC. */}
      {showOrganizationFilter && (
        <div className="min-w-0">
          <FilterSelect
            label="Organization"
            value={currentParty}
            onChange={(value) => updateParam("partyId", value)}
            options={[
              { value: "", label: "All Organizations" },
              ...organizations.map((org) => ({ value: org.id, label: `${org.name} (${org.code})` })),
            ]}
            className="w-full sm:min-w-0"
          />
        </div>
      )}

      <FilterDateInput
        label="From"
        value={currentFrom}
        onChange={(e) => updateParam("from", e.target.value)}
        aria-label="Filter from date"
        className="w-full sm:w-full sm:min-w-0"
      />
      <FilterDateInput
        label="To"
        value={currentTo}
        onChange={(e) => updateParam("to", e.target.value)}
        aria-label="Filter to date"
        className="w-full sm:w-full sm:min-w-0"
      />
      {hasActiveFilters && (
        <button
          type="button"
          onClick={clearAllFilters}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 font-body text-sm font-semibold text-text-secondary hover:border-primary hover:text-text-primary transition-colors cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:col-span-2 xl:col-span-1"
          title="Reset all filters"
        >
          <X size={14} />
          <span>Reset</span>
        </button>
      )}
    </div>
  );
}
