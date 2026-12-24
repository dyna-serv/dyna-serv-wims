"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { AutosuggestSearchInput } from "@/components/ui/AutosuggestSearchInput";
import { FilterPopover } from "@/components/ui/FilterPopover";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ExternalLink, MapPinned, Pencil, X } from "@/components/ui/icons";
import type { LocationMapRow } from "@/lib/db/queries/locations";
import { operationalMapCells, type SavedWarehouseLayout } from "@/lib/db/queries/warehouse-layout";
import {
  rackLabelsForMap,
  totalPalletPositionCount,
  warehouseMapViewBox,
} from "@/lib/location-map/layout";
import { getLocationCapacitySummary, getMapCellDisplayStatus, type LocationMapStatus } from "@/lib/location-map/status";
import { toggleMapSelection } from "@/lib/location-map/selection";
import { WarehouseRackEditor } from "./WarehouseRackEditor";

const STATUS_META: Record<LocationMapStatus, { label: string; color: string; className: string }> = {
  available: { label: "Available", color: "#10B981", className: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  occupied: { label: "Occupied", color: "#2563EB", className: "bg-blue-50 text-blue-800 border-blue-200" },
  near_capacity: { label: "Near capacity", color: "#F59E0B", className: "bg-amber-50 text-amber-900 border-amber-200" },
  full: { label: "Full", color: "#EF4444", className: "bg-red-50 text-red-800 border-red-200" },
  unavailable: { label: "Unavailable", color: "#94A3B8", className: "bg-slate-100 text-slate-700 border-slate-200" },
};

const LOCATION_TYPE_LABELS: Record<string, string> = {
  receiving_bay: "Receiving bay",
  inspection: "Inspection",
  storage: "Storage",
  picking: "Picking",
  dispatch: "Dispatch",
};

function formatNumber(value: number, maximumFractionDigits = 2): string {
  return value.toLocaleString(undefined, { maximumFractionDigits });
}

function statusForCell(row: LocationMapRow | undefined, isDisabled = false): { color: string; label: string } {
  if (!row || isDisabled) return { color: STATUS_META.unavailable.color, label: isDisabled ? "Disabled" : "No location assigned" };
  const status = getMapCellDisplayStatus(row?.status, row?.occupiedCbm);
  return { color: STATUS_META[status].color, label: STATUS_META[status].label };
}

export function LocationMapView({
  rows,
  layout,
  canManage = false,
  organizationOptions: suppliedOrganizationOptions = [],
  initialSelectedLabel,
  initialSelectedLocationId,
  initialSearch,
}: {
  rows: LocationMapRow[];
  layout: SavedWarehouseLayout;
  canManage?: boolean;
  organizationOptions?: string[];
  initialSelectedLabel?: string;
  initialSelectedLocationId?: string;
  initialSearch?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [search, setSearch] = useState(initialSearch ?? "");
  const [statusFilter, setStatusFilter] = useState("all");
  const [rackFilter, setRackFilter] = useState("all");
  const [organizationFilter, setOrganizationFilter] = useState("all");
  const [mapView, setMapView] = useState<{ centerX: number; centerY: number; zoom: number } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>(
    initialSelectedLocationId ? [initialSelectedLocationId]
      : initialSelectedLabel ? rows.filter((row) => row.label === initialSelectedLabel).map((row) => row.id).slice(0, 1) : [],
  );

  const rowByLabel = useMemo(() => new Map(rows.map((row) => [row.label, row])), [rows]);
  const rowById = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const rackByCode = useMemo(() => new Map(layout.racks.map((rack) => [rack.rack, rack])), [layout.racks]);
  const mapBounds = [...layout.racks, ...(layout.areas ?? []).map((area) => ({ rack: area.code, levels: 1, positions: 1, x: area.x, y: area.y, width: area.width, height: area.height, verticalPositions: true }))];
  const baseViewBox = warehouseMapViewBox(mapBounds).split(" ").map(Number);
  const [baseX, baseY, baseWidth, baseHeight] = baseViewBox;
  const currentView = mapView ?? { centerX: baseX + baseWidth / 2, centerY: baseY + baseHeight / 2, zoom: 1 };
  const viewWidth = baseWidth / currentView.zoom;
  const viewHeight = baseHeight / currentView.zoom;
  const visibleViewBox = `${currentView.centerX - viewWidth / 2} ${currentView.centerY - viewHeight / 2} ${viewWidth} ${viewHeight}`;
  const zoomMap = (factor: number) => setMapView((view) => {
    const current = view ?? { centerX: baseX + baseWidth / 2, centerY: baseY + baseHeight / 2, zoom: 1 };
    return { ...current, zoom: Math.min(4, Math.max(1, current.zoom * factor)) };
  });
  const renderedCells = useMemo(() => operationalMapCells(layout), [layout]);
  const normalizedSearch = search.trim().toLowerCase();
  const organizationOptions = useMemo(
    () => Array.from(new Set(suppliedOrganizationOptions)).sort((a, b) => a.localeCompare(b)),
    [suppliedOrganizationOptions],
  );
  const activeMapFilterCount = Number(statusFilter !== "all") + Number(rackFilter !== "all") + Number(organizationFilter !== "all");

  const filteredRows = useMemo(() => rows.filter((row) => {
    const searchable = [
      row.label,
      row.zone,
      row.mapRack,
      row.mapLevel,
      row.mapPosition,
      row.rack,
      row.level,
      row.position,
      row.locationType,
      ...row.itemCodes,
      ...row.lotNumbers,
      ...row.organizationNames,
    ].join(" ").toLowerCase();

    return (
      (!normalizedSearch || searchable.includes(normalizedSearch)) &&
      (statusFilter === "all" || getMapCellDisplayStatus(row.status, row.occupiedCbm) === statusFilter) &&
      (rackFilter === "all" || (row.mapRack ?? row.rack) === rackFilter) &&
      (organizationFilter === "all" || row.organizationNames.includes(organizationFilter))
    );
  }), [normalizedSearch, organizationFilter, rackFilter, rows, statusFilter]);

  const filteredIds = useMemo(() => new Set(filteredRows.map((row) => row.id)), [filteredRows]);

  const selectedRows = useMemo(
    () => selectedIds
      .map((id) => rowById.get(id))
      .filter((row): row is LocationMapRow => Boolean(row)),
    [rowById, selectedIds],
  );
  const selectedCells = useMemo(() => layout.cells.filter((cell) => cell.locationId && selectedIds.includes(cell.locationId)), [layout.cells, selectedIds]);
  const selectedRow = selectedRows.length === 1 ? selectedRows[0] : undefined;
  const selectedCapacity = selectedRow
    ? getLocationCapacitySummary(selectedRow.maxCbmCapacity, selectedRow.occupiedCbm)
    : null;
  const mobileRackCode = rackFilter !== "all"
    ? rackFilter
    : selectedRow?.mapRack ?? selectedRow?.rack ?? layout.racks[0]?.rack ?? "";
  const mobileRackCells = renderedCells
    .filter((cell) => cell.rack === mobileRackCode)
    .filter((cell) => !cell.locationId || filteredIds.has(cell.locationId))
    .sort((a, b) => Number(b.level.split("–")[0]) - Number(a.level.split("–")[0]) || Number(a.position) - Number(b.position));
  const mappedRows = filteredRows.filter((row) => row.isMapped);
  const unmappedRows = filteredRows.filter((row) => !row.isMapped);
  const unmappedStockCount = unmappedRows.filter((row) => row.totalUnits > 0 || row.totalBoxes > 0 || row.occupiedCbm > 0).length;
  const rackLabels = rackLabelsForMap(layout.racks);
  const visibleLayouts = rackFilter === "all"
    ? layout.racks
    : layout.racks.filter((rack) => rack.rack === rackFilter);
  const visibleCells = rackFilter === "all"
    ? renderedCells
    : renderedCells.filter((cell) => cell.rack === rackFilter);
  const palletPositionCount = totalPalletPositionCount(visibleLayouts);
  const palletPositionDescription = rackFilter === "all"
    ? `${palletPositionCount.toLocaleString()} mapped rack cells across ${visibleLayouts.length} racks`
    : `Rack ${rackFilter}: ${palletPositionCount.toLocaleString()} pallet positions (${visibleLayouts[0]?.levels ?? 0} levels × ${visibleLayouts[0]?.positions ?? 0} positions)`;
  const mapSummary = useMemo(() => filteredRows.reduce(
    (summary, row) => ({
      pieces: summary.pieces + row.totalUnits,
      boxes: summary.boxes + row.totalBoxes,
      cbm: summary.cbm + row.occupiedCbm,
    }),
    { pieces: 0, boxes: 0, cbm: 0 },
  ), [filteredRows]);
  const mapSummaryScope = rackFilter === "all" ? "All warehouse" : `Rack ${rackFilter}`;
  const selectedSummary = useMemo(() => selectedRows.reduce(
    (summary, row) => ({
      pieces: summary.pieces + row.totalUnits,
      boxes: summary.boxes + row.totalBoxes,
      cbm: summary.cbm + row.occupiedCbm,
      items: summary.items + row.itemCount,
      lots: summary.lots + row.lotCount,
    }),
    { pieces: 0, boxes: 0, cbm: 0, items: 0, lots: 0 },
  ), [selectedRows]);

  function selectLocation(row: LocationMapRow | undefined, additive = false) {
    if (!row) return;
    const nextSelectedIds = toggleMapSelection(selectedIds, row.id, additive);
    setSelectedIds(nextSelectedIds);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", "locations");
    params.set("view", "map");
    const focusId = nextSelectedIds.at(-1);
    if (focusId) params.set("id", focusId);
    else params.delete("id");
    params.delete("label");
    router.replace(`/enrollment?${params.toString()}`, { scroll: false });
  }

  function clearSelection() {
    setSelectedIds([]);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", "locations");
    params.set("view", "map");
    params.delete("label");
    params.delete("id");
    router.replace(`/enrollment?${params.toString()}`, { scroll: false });
  }

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-2xl border border-border bg-surface p-4 shadow-elevation-1">
        <div>
          <div className="flex items-center gap-2">
            <MapPinned size={20} className="text-primary" aria-hidden="true" />
            <h2 className="font-heading text-lg font-semibold text-on-surface">Warehouse map</h2>
          </div>
          <p className="mt-1 font-body text-body-sm text-text-grey">
            Live location occupancy from the saved warehouse layout. CBM capacity and stock status come from canonical locations.
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Search warehouse locations</span>
            <AutosuggestSearchInput
              aria-label="Search warehouse map locations"
              value={search}
              onSearch={setSearch}
              suggestions={filteredRows.slice(0, 20).map((row) => ({
                id: row.id,
                label: row.label || `${row.zone} ${row.mapRack ?? row.rack ?? ""}`.trim(),
                description: [row.itemCodes.slice(0, 3).join(", "), row.lotNumbers.slice(0, 2).join(", "), row.organizationNames.slice(0, 2).join(", ")].filter(Boolean).join(" · "),
              }))}
              placeholder="Search locations, items, lots, or organizations"
              inputClassName="min-h-11 w-full rounded-xl border border-outline-variant bg-surface-white pl-9 pr-10 text-body-sm text-on-surface outline-hidden focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </label>
          <FilterPopover
            label="Map filters"
            activeCount={activeMapFilterCount}
            onClear={activeMapFilterCount ? () => { setStatusFilter("all"); setRackFilter("all"); setOrganizationFilter("all"); } : undefined}
          >
            <div className="grid min-w-0 gap-3">
              <label className="grid gap-1.5 text-sm font-semibold text-text-primary">Status
                <SearchableSelect value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="h-11 w-full rounded-xl border border-outline-variant bg-surface-white px-3 text-body-sm text-on-surface outline-hidden focus:border-primary focus:ring-2 focus:ring-primary/20">
                  <option value="all">All statuses</option>
                  {Object.entries(STATUS_META).filter(([value]) => value !== "unavailable").map(([value, meta]) => <option key={value} value={value}>{meta.label}</option>)}
                </SearchableSelect>
              </label>
              <label className="grid gap-1.5 text-sm font-semibold text-text-primary">Rack
                <SearchableSelect value={rackFilter} onChange={(event) => setRackFilter(event.target.value)} className="h-11 w-full rounded-xl border border-outline-variant bg-surface-white px-3 text-body-sm text-on-surface outline-hidden focus:border-primary focus:ring-2 focus:ring-primary/20">
                  <option value="all">All racks</option>
                  {rackLabels.map((rack) => <option key={rack} value={rack}>Rack {rack}</option>)}
                </SearchableSelect>
              </label>
              <label className="grid gap-1.5 text-sm font-semibold text-text-primary">Organization
                <SearchableSelect value={organizationFilter} onChange={(event) => setOrganizationFilter(event.target.value)} className="h-11 w-full rounded-xl border border-outline-variant bg-surface-white px-3 text-body-sm text-on-surface outline-hidden focus:border-primary focus:ring-2 focus:ring-primary/20">
                  <option value="all">All organizations</option>
                  {organizationOptions.map((organization) => <option key={organization} value={organization}>{organization}</option>)}
                </SearchableSelect>
              </label>
            </div>
          </FilterPopover>
        </div>
      </div>

      <section className="rounded-xl border border-border bg-surface p-3" aria-label="Map legend and summary">
        <div className="flex flex-wrap items-center gap-2">
          {Object.entries(STATUS_META).filter(([value]) => value !== "unavailable").map(([value, meta]) => (
            <span key={value} className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 font-label text-label ${meta.className}`}>
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: meta.color }} aria-hidden="true" />{meta.label}
            </span>
          ))}
          <details className="group relative ml-auto">
            <summary className="inline-flex min-h-10 cursor-pointer list-none items-center rounded-lg px-2 font-label text-label font-semibold text-brand-navy underline focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">Map details</summary>
            <div className="absolute right-0 top-full z-20 mt-1 w-[min(22rem,calc(100vw-2rem))] space-y-2 rounded-xl border border-border bg-surface p-3 text-sm text-text-primary shadow-elevation-2">
              <p>{mappedRows.length} mapped locations{unmappedRows.length > 0 ? ` · ${unmappedRows.length} outside the layout (${unmappedStockCount} with stock)` : ""}</p>
              <p>{palletPositionDescription}</p>
              {layout.merges.length > 0 && <p>{new Set(renderedCells.filter((cell) => cell.locationId && !cell.isDisabled).map((cell) => cell.locationId)).size} assigned locations · {layout.merges.length} merged locations</p>}
              <p className="border-t border-border pt-2 text-text-secondary">Empty assigned cells are available. Cells with stock are occupied. Disabled or unassigned cells are unavailable.</p>
              <p className="text-text-secondary">Hold Shift and select cells to compare their stock.</p>
            </div>
          </details>
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="min-w-0 rounded-2xl bg-surface-white p-3 shadow-elevation-1 sm:p-5" aria-label="Interactive warehouse rack map">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <p className="font-label text-label uppercase tracking-wider text-text-grey">{layout.version === 0 ? "Reference layout — migration pending" : `Layout version ${layout.version}`}</p>
              <p className="font-body text-body-sm text-text-grey">Select a cell to inspect its live details.</p>
            </div>
            <div className="flex flex-wrap items-center gap-1" aria-label="Map navigation">
              <button type="button" onClick={() => zoomMap(1.5)} aria-label="Zoom in" className="min-h-11 min-w-11 rounded-lg border border-outline-variant bg-white px-2 font-semibold text-on-surface">+</button>
              <button type="button" onClick={() => zoomMap(1 / 1.5)} aria-label="Zoom out" className="min-h-11 min-w-11 rounded-lg border border-outline-variant bg-white px-2 font-semibold text-on-surface">−</button>
            </div>
          </div>
          <div className="overflow-x-auto rounded-xl border border-outline-variant/70 bg-slate-50 p-2">
            <svg
              viewBox={visibleViewBox}
              role="group"
              aria-label="Saved warehouse rack layout"
              className={`h-auto ${rackFilter === "all" ? "min-w-[1120px] w-full" : "min-w-[520px] w-full max-w-[760px]"}`}
            >
              <text x="24" y="34" className="fill-slate-700 text-[22px] font-bold">DSGC WAREHOUSE</text>
              <text x="24" y="58" className="fill-slate-500 text-[13px]">Rack positions · live WIMS status</text>
              {(layout.areas ?? []).map((area) => (
                <g key={area.id} aria-label={`${area.name}, ${area.areaType} area`}>
                  <rect x={area.x} y={area.y} width={area.width} height={area.height} rx="8" fill="#E2E8F0" stroke="#475569" strokeDasharray="6 4" />
                  <text x={area.x + area.width / 2} y={area.y + area.height / 2} textAnchor="middle" dominantBaseline="middle" className="fill-slate-700 text-[12px] font-semibold">{area.name}</text>
                  <text x={area.x + area.width / 2} y={area.y + area.height / 2 + 16} textAnchor="middle" className="fill-slate-500 text-[9px]">{area.areaType.toUpperCase()}</text>
                </g>
              ))}
              {visibleCells.map((cell) => {
                const row = cell.locationId ? rowById.get(cell.locationId) : layout.version === 0 ? rowByLabel.get(cell.label) : undefined;
                const { color, label } = statusForCell(row, cell.isDisabled);
                const rack = rackByCode.get(cell.rack);
                const selected = Boolean(row && selectedIds.includes(row.id));
                const isFilteredOut = Boolean(row && !filteredIds.has(row.id));
                return (
                  <g
                    key={cell.key}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selected}
                    aria-label={`${cell.label}: ${isFilteredOut ? "filtered out" : label}`}
                    onClick={(event) => { if (row && !cell.isDisabled) selectLocation(row, event.shiftKey); }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        if (row && !cell.isDisabled) selectLocation(row, event.shiftKey);
                      }
                    }}
                    className="cursor-pointer outline-hidden"
                    opacity={isFilteredOut ? 0.18 : 1}
                    transform={rack?.rotationDegrees ? `rotate(${rack.rotationDegrees} ${rack.x + rack.width / 2} ${rack.y + rack.height / 2})` : undefined}
                  >
                    <rect
                      x={cell.x}
                      y={cell.y}
                      width={cell.width - 0.8}
                      height={cell.height - 0.8}
                      rx="1.5"
                      fill={color}
                      stroke={selected ? "#0F172A" : "#CBD5E1"}
                      strokeWidth={selected ? 3 : 0.8}
                    />
                    {cell.height >= 28 && cell.width >= 30 && (
                      <text x={cell.x + cell.width / 2} y={cell.y + cell.height / 2 + 3} textAnchor="middle" className="pointer-events-none fill-slate-700 text-[7px] font-semibold">
                        {cell.label}
                      </text>
                    )}
                  </g>
                );
              })}
              {layout.racks
                .filter((layout) => rackFilter === "all" || layout.rack === rackFilter)
                .map((layout) => {
                  const cellWidth = layout.width / (layout.verticalPositions ? layout.levels : layout.positions);
                  const cellHeight = layout.height / (layout.verticalPositions ? layout.positions : layout.levels);
                    // Reserve separate vertical bands so rack titles never
                    // collide with the level/position headers.
                    const rackTitleY = layout.y - 42;
                    const headerY = layout.y - 18;
                  return (
                    <g key={`${layout.rack}-labels`} className="pointer-events-none" transform={layout.rotationDegrees ? `rotate(${layout.rotationDegrees} ${layout.x + layout.width / 2} ${layout.y + layout.height / 2})` : undefined}>
                      <text
                        x={layout.x}
                        y={rackTitleY}
                        className="fill-slate-700 text-[18px] font-bold"
                      >
                        RACK {layout.rack}
                      </text>
                      {layout.verticalPositions ? (
                        <>
                          <text x={layout.x - 14} y={headerY} textAnchor="end" className="fill-slate-500 text-[7px] font-bold">
                            POS
                          </text>
                          {Array.from({ length: layout.positions }, (_, positionIndex) => (
                            <text
                              key={`${layout.rack}-position-${layout.positions - positionIndex}`}
                              x={layout.x - 14}
                              y={layout.y + positionIndex * cellHeight + cellHeight / 2 + 2.5}
                              textAnchor="end"
                              className="fill-slate-500 text-[8px] font-mono font-semibold"
                            >
                              {layout.positions - positionIndex}
                            </text>
                          ))}
                          {Array.from({ length: layout.levels }, (_, levelIndex) => (
                            <text
                              key={`${layout.rack}-level-${layout.levels - levelIndex}`}
                              x={layout.x + levelIndex * cellWidth + cellWidth / 2}
                              y={headerY}
                              textAnchor="middle"
                              className="fill-slate-500 text-[8px] font-mono font-semibold"
                            >
                              L{layout.levels - levelIndex}
                            </text>
                          ))}
                        </>
                      ) : (
                        <>
                          <text x={layout.x - 14} y={headerY} textAnchor="end" className="fill-slate-500 text-[7px] font-bold">LVL</text>
                          {Array.from({ length: layout.positions }, (_, positionIndex) => (
                            <text
                              key={`${layout.rack}-position-${positionIndex}`}
                              x={layout.x + positionIndex * cellWidth + cellWidth / 2}
                              y={headerY}
                              textAnchor="middle"
                              className="fill-slate-500 text-[8px] font-mono font-semibold"
                            >
                              {layout.reversePositions ? layout.positions - positionIndex : positionIndex + 1}
                            </text>
                          ))}
                          {Array.from({ length: layout.levels }, (_, levelIndex) => (
                            <text key={`${layout.rack}-level-${layout.levels - levelIndex}`} x={layout.x - 14} y={layout.y + levelIndex * cellHeight + cellHeight / 2 + 2.5} textAnchor="end" className="fill-slate-500 text-[8px] font-mono font-semibold">
                              {layout.levels - levelIndex}
                            </text>
                          ))}
                        </>
                      )}
                    </g>
                  );
                })}
            </svg>
          </div>
          <section className="mt-4 rounded-xl border border-outline-variant bg-white p-3 lg:hidden" aria-label="Rack positions list">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="font-heading text-data-display font-semibold text-on-surface">Browse rack positions</h3>
                <p className="mt-1 text-sm text-text-grey">Choose a rack, then select a location. This list works without map dragging or horizontal scrolling.</p>
              </div>
              <label className="w-full max-w-sm text-sm font-semibold text-on-surface">
                Rack
                <SearchableSelect
                  value={mobileRackCode}
                  onChange={(event) => setRackFilter(event.target.value)}
                  className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface focus-visible:outline-2 focus-visible:outline-brand-navy"
                >
                  {layout.racks.map((rack) => <option key={rack.rack} value={rack.rack}>{rack.name ?? `Rack ${rack.rack}`}</option>)}
                </SearchableSelect>
              </label>
            </div>
            <div className="mt-3 grid max-h-96 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3" role="group" aria-label={`${mobileRackCode} rack cells`}>
              {mobileRackCells.map((cell) => {
                const row = cell.locationId ? rowById.get(cell.locationId) : layout.version === 0 ? rowByLabel.get(cell.label) : undefined;
                const { label } = statusForCell(row, cell.isDisabled);
                const selected = Boolean(row && selectedIds.includes(row.id));
                const locationName = row?.label ?? cell.label;
                return row && !cell.isDisabled ? (
                  <button
                    key={cell.key}
                    type="button"
                    aria-pressed={selected}
                    onClick={(event) => selectLocation(row, event.shiftKey)}
                    className={`min-h-14 rounded-lg border px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-brand-navy ${selected ? "border-brand-navy bg-blue-50" : "border-outline-variant bg-white"}`}
                  >
                    <span className="block truncate font-semibold text-on-surface">{locationName}</span>
                    <span className="mt-0.5 block text-sm text-text-grey">Level {cell.level} · Position {cell.position} · {label}</span>
                  </button>
                ) : (
                  <div key={cell.key} aria-label={`${locationName}: ${label}`} className="min-h-14 rounded-lg border border-outline-variant bg-slate-50 px-3 py-2 text-sm text-text-grey">
                    <span className="block truncate font-semibold text-on-surface">{locationName}</span>
                    <span className="mt-0.5 block">Level {cell.level} · Position {cell.position} · {label}</span>
                  </div>
                );
              })}
              {mobileRackCells.length === 0 && <p className="col-span-full rounded-lg bg-slate-50 p-3 text-sm text-text-grey">No locations in this rack match the current filters.</p>}
            </div>
            {selectedIds.length > 1 && <p className="mt-2 text-sm text-text-grey">Use Shift+Enter or Shift+Space to compare another position with the keyboard.</p>}
          </section>
        </section>

        <aside className="rounded-2xl bg-surface-white p-4 shadow-elevation-1 sm:p-5" aria-live="polite">
          <section aria-label={`${mapSummaryScope} inventory summary`} className="mb-5 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
              <h3 className="truncate font-heading text-eyebrow uppercase text-on-surface">{mapSummaryScope}</h3>
              <span className="shrink-0 font-body text-[10px] text-text-grey">Live totals</span>
            </div>
            <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 sm:grid-cols-4 sm:divide-y-0">
              <div className="min-w-0 px-2 py-2.5 text-center">
                <p className="font-label text-[9px] font-bold uppercase leading-tight tracking-wide text-text-grey">Pallet positions</p>
                <p className="mt-1 truncate font-mono text-sm font-bold text-on-surface" title={formatNumber(palletPositionCount, 0)}>{formatNumber(palletPositionCount, 0)}</p>
                <p className="mt-0.5 font-body text-[9px] text-text-grey">map maximum</p>
              </div>
              <div className="min-w-0 px-2 py-2.5 text-center">
                <p className="font-label text-[9px] font-bold uppercase leading-tight tracking-wide text-text-grey">PCS</p>
                <p className="mt-1 truncate font-mono text-sm font-bold text-on-surface" title={formatNumber(mapSummary.pieces, 0)}>{formatNumber(mapSummary.pieces, 0)}</p>
              </div>
              <div className="min-w-0 px-2 py-2.5 text-center">
                <p className="font-label text-[9px] font-bold uppercase leading-tight tracking-wide text-text-grey">Boxes</p>
                <p className="mt-1 truncate font-mono text-sm font-bold text-on-surface" title={formatNumber(mapSummary.boxes)}>{formatNumber(mapSummary.boxes)}</p>
              </div>
              <div className="min-w-0 px-2 py-2.5 text-center">
                <p className="font-label text-[9px] font-bold uppercase leading-tight tracking-wide text-text-grey">CBM</p>
                <p className="mt-1 truncate font-mono text-sm font-bold text-on-surface" title={formatNumber(mapSummary.cbm, 2)}>{formatNumber(mapSummary.cbm, 2)}</p>
              </div>
            </div>
          </section>
          {selectedRows.length > 1 && (
            <section aria-label="Selected locations summary" className="mb-5 overflow-hidden rounded-xl border border-brand-navy/20 bg-blue-50">
              <div className="flex items-center justify-between gap-2 border-b border-brand-navy/10 px-3 py-2">
                <h3 className="font-heading text-eyebrow uppercase text-brand-navy">
                  {selectedRows.length} locations selected
                </h3>
                <button type="button" onClick={clearSelection} className="inline-flex items-center gap-1 rounded px-1.5 py-1 font-label text-[10px] font-bold text-brand-navy hover:bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-navy/30">
                  <X size={12} aria-hidden="true" /> Clear
                </button>
              </div>
              <div className="grid grid-cols-3 divide-x divide-brand-navy/10">
                <div className="min-w-0 px-2 py-2.5 text-center">
                  <p className="font-label text-[9px] font-bold uppercase leading-tight tracking-wide text-text-grey">PCS</p>
                  <p className="mt-1 truncate font-mono text-sm font-bold text-on-surface" title={formatNumber(selectedSummary.pieces, 0)}>{formatNumber(selectedSummary.pieces, 0)}</p>
                </div>
                <div className="min-w-0 px-2 py-2.5 text-center">
                  <p className="font-label text-[9px] font-bold uppercase leading-tight tracking-wide text-text-grey">Boxes</p>
                  <p className="mt-1 truncate font-mono text-sm font-bold text-on-surface" title={formatNumber(selectedSummary.boxes)}>{formatNumber(selectedSummary.boxes)}</p>
                </div>
                <div className="min-w-0 px-2 py-2.5 text-center">
                  <p className="font-label text-[9px] font-bold uppercase leading-tight tracking-wide text-text-grey">CBM</p>
                  <p className="mt-1 truncate font-mono text-sm font-bold text-on-surface" title={formatNumber(selectedSummary.cbm, 2)}>{formatNumber(selectedSummary.cbm, 2)}</p>
                </div>
              </div>
              <p className="border-t border-brand-navy/10 px-3 py-2 font-body text-[11px] text-text-grey">
                {selectedSummary.items} items · {selectedSummary.lots} lots
              </p>
            </section>
          )}
          {selectedRow ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-label text-label uppercase tracking-wider text-text-grey">Selected location</p>
                  <h3 className="mt-1 font-mono text-data-display font-semibold text-brand-navy">{selectedRow.label}</h3>
                </div>
                <span className={`rounded-full border px-2.5 py-1 font-label text-label ${STATUS_META[getMapCellDisplayStatus(selectedRow.status, selectedRow.occupiedCbm)].className}`}>
                  {STATUS_META[getMapCellDisplayStatus(selectedRow.status, selectedRow.occupiedCbm)].label}
                </span>
              </div>
              <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 font-body text-body-sm">
                <div><dt className="text-text-grey">Rack / level / position</dt><dd className="mt-1 font-semibold text-on-surface">{[selectedRow.mapRack ?? selectedRow.rack, selectedRow.mapLevel ?? selectedRow.level, selectedRow.mapPosition ?? selectedRow.position].filter(Boolean).join(" / ") || "Not mapped"}</dd></div>
                <div><dt className="text-text-grey">Location type</dt><dd className="mt-1 font-semibold text-on-surface">{LOCATION_TYPE_LABELS[selectedRow.locationType] ?? selectedRow.locationType ?? "Not set"}</dd></div>
                <div><dt className="text-text-grey">Occupied</dt><dd className="mt-1 font-semibold text-on-surface">{formatNumber(selectedRow.occupiedCbm, 4)} m³</dd></div>
                <div><dt className="text-text-grey">Available</dt><dd className="mt-1 font-semibold text-on-surface">{selectedCapacity?.availableCbm == null ? "Capacity not set" : `${formatNumber(selectedCapacity.availableCbm, 4)} m³`}</dd></div>
              </dl>
              <details className="mt-4 border-t border-outline-variant/70 pt-3 font-body text-body-sm">
                <summary className="cursor-pointer font-label text-label font-semibold text-brand-navy">Capacity details</summary>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                  <div><dt className="text-text-grey">Maximum</dt><dd className="mt-1 font-semibold text-on-surface">{selectedCapacity?.capacityCbm == null ? "Not set" : `${formatNumber(selectedCapacity.capacityCbm, 4)} m³`}</dd></div>
                  <div><dt className="text-text-grey">Over capacity</dt><dd className="mt-1 font-semibold text-on-surface">{selectedCapacity?.excessCbm == null ? "Not set" : `${formatNumber(selectedCapacity.excessCbm, 4)} m³`}</dd></div>
                  <div><dt className="text-text-grey">Utilization</dt><dd className="mt-1 font-semibold text-on-surface">{selectedCapacity?.utilizationPct == null ? "Not set" : `${formatNumber(selectedCapacity.utilizationPct, 1)}%`}</dd></div>
                </dl>
              </details>
              <details className="mt-3 border-t border-outline-variant/70 pt-3 font-body text-body-sm">
                <summary className="cursor-pointer font-label text-label font-semibold text-brand-navy">Stock contents · {selectedRow.itemCount} items · {selectedRow.lotCount} lots</summary>
                <dl className="mt-3 space-y-3">
                  <div><dt className="text-text-grey">Units</dt><dd className="mt-1 font-semibold text-on-surface">{formatNumber(selectedRow.totalUnits, 0)}</dd></div>
                  <div><dt className="text-text-grey">Item codes</dt><dd className="mt-1 break-words font-semibold text-on-surface">{selectedRow.itemCodes.length ? selectedRow.itemCodes.join(", ") : "No stock"}</dd></div>
                  <div><dt className="text-text-grey">Lots</dt><dd className="mt-1 break-words font-semibold text-on-surface">{selectedRow.lotNumbers.length ? selectedRow.lotNumbers.join(", ") : "No stock"}</dd></div>
                  {selectedRow.organizationNames.length > 0 && <div><dt className="text-text-grey">Organizations</dt><dd className="mt-1 break-words font-semibold text-on-surface">{selectedRow.organizationNames.join(", ")}</dd></div>}
                </dl>
              </details>
              {canManage && <div className="mt-5 grid gap-2 sm:grid-cols-2">
                <Link href={`/enrollment/locations/edit?rack=${encodeURIComponent(selectedRow.mapRack ?? selectedRow.rack ?? "")}`} title="Edit location" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-navy px-3 font-label text-label-sm font-semibold text-white hover:bg-brand-navy/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">
                  <Pencil size={15} aria-hidden="true" /> Edit location
                </Link>
                <Link href={`/enrollment/locations/edit?rack=${encodeURIComponent(selectedRow.mapRack ?? selectedRow.rack ?? "")}`} title="Edit rack details" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-outline-variant bg-white px-3 font-label text-label-sm font-semibold text-brand-navy hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">
                  Edit rack details
                </Link>
              </div>}
              {!canManage && <p role="note" className="mt-5 rounded-lg border border-outline-variant bg-surface-light-grey/60 px-3 py-2 font-body text-body-xs text-text-grey">
                Administrator access is required to edit locations. Use Edit locations above for access guidance.
              </p>}
              <Link href={`/master-data/locations/${selectedRow.id}`} className={`${canManage ? "mt-2" : "mt-5"} inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-outline-variant bg-white px-4 font-label text-label text-brand-navy hover:bg-surface-light-grey focus:outline-hidden focus:ring-2 focus:ring-brand-navy/30`}>
                Open location detail <ExternalLink size={15} aria-hidden="true" />
              </Link>
            </>
          ) : selectedRows.length > 1 ? (
            <div className="space-y-3">
              <div>
                <p className="font-label text-label uppercase tracking-wider text-text-grey">Selected locations</p>
                <p className="mt-1 font-body text-body-sm text-text-grey">Shift-click cells to add or remove them from this group.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {selectedRows.map((row) => (
                  <button key={row.id} type="button" onClick={() => selectLocation(row, true)} className="inline-flex items-center gap-1 rounded-lg border border-brand-navy/20 bg-blue-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-brand-navy hover:bg-blue-100 focus:outline-hidden focus:ring-2 focus:ring-brand-navy/30">
                    {row.label ?? row.zone.toUpperCase()}<X size={12} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex min-h-56 flex-col items-center justify-center text-center">
              <MapPinned size={28} className="text-text-grey" aria-hidden="true" />
              <h3 className="mt-3 font-heading text-headline-md font-semibold text-on-surface">Select a map cell</h3>
              <p className="mt-1 max-w-[230px] font-body text-body-sm text-text-grey">Choose a rack position to see its current capacity and stock summary.</p>
            </div>
          )}
        </aside>
      </div>

      {canManage && <WarehouseRackEditor layout={layout} rows={rows} selectedCells={selectedCells} selectedLocation={selectedRow} />}

      {unmappedRows.length > 0 && unmappedStockCount > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4" aria-label="Unmapped locations">
          <h3 className="font-heading text-data-display font-semibold text-amber-950">Locations outside the rack map</h3>
          <p className="mt-1 font-body text-body-sm text-amber-900">These locations are outside the saved rack layout. {unmappedStockCount} contain stock. Review them in Table View before changing their configuration.</p>
          <div className="mt-3 flex max-h-24 flex-wrap content-start gap-2 overflow-y-auto rounded-lg border border-amber-200 bg-white/60 p-2" aria-label="All unmapped locations">
            {unmappedRows.map((row) => (
              <button key={row.id} type="button" onClick={(event) => selectLocation(row, event.shiftKey)} className="min-h-9 whitespace-nowrap rounded-lg border border-amber-300 bg-white px-3 py-2 font-mono text-xs font-semibold text-amber-950 hover:bg-amber-100 focus:outline-hidden focus:ring-2 focus:ring-amber-400">
                {row.label ?? row.zone.toUpperCase()}
              </button>
            ))}
          </div>
        </section>
      )}

    </div>
  );
}

