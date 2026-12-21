"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useTransition } from "react";
import { FilterDateInput, FilterSearchInput, FilterSelect } from "@/components/ui";
import { FilterPopover } from "@/components/ui/FilterPopover";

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
  const activeFilterCount = ["partyId", "from", "to"].filter((key) => Boolean(searchParams.get(key))).length;
  const onSearchValueChange = useCallback((value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value.trim()) params.set("q", value);
    else params.delete("q");
    params.delete("page");
    startTransition(() => router.replace(`${pathname}?${params.toString()}`));
  }, [pathname, router, searchParams]);

  const clearAllFilters = useCallback(() => {
    const params = new URLSearchParams();
    const activeTab = searchParams.get("tab");
    if (activeTab) params.set("tab", activeTab);
    startTransition(() => router.replace(`${pathname}?${params.toString()}`));
  }, [pathname, router, searchParams]);

  return { searchValue, onSearchValueChange, activeFilterCount, clearAllFilters };
}

interface DocumentsFilterBarProps {
  organizations: FilterPartyOption[];
  activeTab: string;
  showOrganizationFilter: boolean;
  showSearch?: boolean;
  mode?: "trigger" | "fields";
}

export function DocumentsFilterBar({
  organizations,
  activeTab,
  showOrganizationFilter,
  showSearch = false,
  mode = "trigger",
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

  const hasActiveFilters = Boolean(currentParty || currentFrom || currentTo || (showSearch && currentSearch));
  const activeFilterCount = [currentParty, currentFrom, currentTo, showSearch ? currentSearch : ""].filter(Boolean).length;

  const filterFields = (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      {showOrganizationFilter && <FilterSelect
        label="Organization"
        value={currentParty}
        onChange={(value) => updateParam("partyId", value)}
        options={[
          { value: "", label: "All Organizations" },
          ...organizations.map((org) => ({ value: org.id, label: `${org.name} (${org.code})` })),
        ]}
        className="w-full min-w-0 sm:!min-w-0"
      />}
      <FilterDateInput label="From" value={currentFrom} onChange={(e) => updateParam("from", e.target.value)} aria-label="Filter from date" className="w-full sm:w-full sm:min-w-0" />
      <FilterDateInput label="To" value={currentTo} onChange={(e) => updateParam("to", e.target.value)} aria-label="Filter to date" className="w-full sm:w-full sm:min-w-0" />
    </div>
  );

  if (mode === "fields") return filterFields;

  return (
    <div className="flex w-full min-w-0 flex-wrap items-end justify-between gap-3">
      {showSearch && (
        <div className="min-w-0 flex-1">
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
      <div className="hidden lg:block">
        <FilterPopover activeCount={activeFilterCount} onClear={hasActiveFilters ? clearAllFilters : undefined}>
          {filterFields}
        </FilterPopover>
      </div>
    </div>
  );
}
