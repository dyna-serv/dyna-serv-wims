"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { MapPin, MapPinned, Plus, Layers } from "@/components/ui/icons";
import { DataTable } from "./DataTable";
import type { LocationMapRow } from "@/lib/db/queries/locations";
import { ExportDataButton } from "@/components/shared/ExportDataButton";
import { useEnrollmentTableSearch } from "./useEnrollmentTableSearch";
import { DeleteMasterRecord } from "./DeleteMasterRecord";
import { createCycleCountAction } from "@/app/(authenticated)/inventory/actions";
import { displayLocationLabel } from "@/lib/location-map/label";

function displayLocationField(value: unknown): string | null {
  if (typeof value !== "string") return value == null ? null : String(value);
  const normalized = value.trim();
  return !normalized || normalized.toLowerCase() === "undefined" || normalized.toLowerCase() === "null" ? null : normalized;
}

export function LocationsEnrollmentTable({
  data,
  canManage = false,
  canCreateCount = false,
  search = "",
}: {
  data: LocationMapRow[];
  canManage?: boolean;
  canCreateCount?: boolean;
  search?: string;
}) {
  const tableSearch = useEnrollmentTableSearch(search);
  const columns = useMemo<ColumnDef<LocationMapRow, unknown>[]>(() => [
    // 1. Location Label (e.g. A-01-01-01)
    {
      accessorKey: "label",
      header: "Location Label",
      meta: {
        filterVariant: "text",
        filterLabel: "Location Label",
      },
      cell: (info) => <span className="font-mono font-bold text-brand-navy">{displayLocationLabel(displayLocationField(info.getValue())) ?? "Unmapped location"}</span>,
    },

    // 2. Rack — this is the same grouping and identity used by the map.
    {
      id: "rack",
      accessorFn: (row) => row.mapRack ?? row.rack,
      header: "Rack",
      meta: {
        filterVariant: "text",
        filterLabel: "Rack",
      },
      cell: (info) => <span className="font-mono text-sm font-semibold text-slate-800">{String(info.getValue() ?? "—")}</span>,
    },

    {
      accessorKey: "isMapped",
      header: "Map",
      meta: { filterVariant: "boolean", filterLabel: "On map" },
      cell: (info) => info.getValue() ? (
        <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-800">Mapped</span>
      ) : (
        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900">Unmapped</span>
      ),
    },

    // 3. Level & Position
    {
      id: "coordinates",
      header: "Level / Pos",
      accessorFn: (row) => (row.mapLevel ?? row.level) && (row.mapPosition ?? row.position)
        ? `L${row.mapLevel ?? row.level} / P${row.mapPosition ?? row.position}` : "—",
      meta: {
        filterVariant: "text",
        filterLabel: "Coordinates",
      },
      cell: (info) => <span className="font-mono text-sm text-text-grey">{String(info.getValue())}</span>,
    },

    // 4. Type (Floor, Rack, Staging, Quarantine)
    {
      accessorKey: "locationType",
      header: "Type",
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Location Type",
        filterOptions: [
          { label: "Standard Rack", value: "standard_rack" },
          { label: "Floor Storage", value: "floor_storage" },
          { label: "Staging Bay", value: "staging_bay" },
          { label: "Quarantine", value: "quarantine" },
        ],
      },
      cell: (info) => (
        <span className="text-xs font-medium text-slate-700 capitalize">
          {String(info.getValue()).replace("_", " ")}
        </span>
      ),
    },

    // 5. Max CBM Capacity (Numeric Range)
    {
      accessorKey: "maxCbmCapacity",
      header: "Max CBM",
      meta: {
        filterVariant: "numeric-range",
        filterLabel: "Max CBM",
        align: "right",
      },
      cell: (info) => (
        <span className="font-mono text-sm text-slate-900 font-semibold">
          {info.getValue() == null ? "—" : `${Number(info.getValue()).toLocaleString(undefined, { maximumFractionDigits: 2 })} m³`}
        </span>
      ),
    },

    {
      id: "capacityBalance",
      header: "CBM available / excess",
      accessorFn: (row) => row.maxCbmCapacity === null ? null : Number(row.maxCbmCapacity) - row.occupiedCbm,
      meta: { align: "right" },
      cell: (info) => {
        const balance = info.getValue() as number | null;
        return balance === null ? <span className="text-text-grey">Capacity missing</span> : (
          <span className={`font-mono text-sm font-semibold ${balance < 0 ? "text-red-800" : "text-slate-900"}`}>
            {balance < 0 ? `${Math.abs(balance).toFixed(2)} m³ excess` : `${balance.toFixed(2)} m³ available`}
          </span>
        );
      },
    },

    // 6. Status
    {
      accessorKey: "isActive",
      header: "Status",
      meta: {
        filterVariant: "boolean",
        filterLabel: "Active Status",
      },
      cell: (info) => {
        const active = Boolean(info.getValue());
        return (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
              active
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : "bg-slate-100 text-slate-600 border border-slate-200"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-emerald-500" : "bg-slate-400"}`} />
            {active ? "Active" : "Inactive"}
          </span>
        );
      },
    },

    // 7. Actions
    {
      id: "actions",
      header: "Actions",
      meta: {
        align: "right",
      },
      cell: (info) => {
        const loc = info.row.original;
        return (
          <div className="flex items-center justify-end gap-1.5">
            {loc.label && loc.isMapped && (
              <Link
                href={`/enrollment?tab=locations&view=map&id=${encodeURIComponent(loc.id)}`}
                aria-label={`Locate ${loc.label} on map`}
                title="Locate on map"
                className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-outline-variant bg-surface-white px-3 text-sm font-semibold text-on-surface shadow-xs transition-colors hover:bg-surface-variant focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
              >
                <MapPinned size={13} aria-hidden="true" />
                Map
              </Link>
            )}
            <Link
              href={`/master-data/locations/${loc.id}`}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-3 text-sm font-semibold text-on-surface shadow-xs transition-colors hover:bg-surface-variant focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
            >
              View
            </Link>
            {canCreateCount && <form action={createCycleCountAction}>
              <input type="hidden" name="locationId" value={loc.id} />
              <button type="submit" title="Starts the existing stock-count and reconciliation flow. No quantities change until that workflow is approved and posted." className="inline-flex min-h-11 items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-3 text-sm font-semibold text-on-surface hover:bg-surface-variant focus-visible:outline-2 focus-visible:outline-brand-navy">Clear location stock</button>
            </form>}
            {canManage && <DeleteMasterRecord target="location" id={loc.id} name={loc.label || "Unmapped location"} />}
          </div>
        );
      },
    },
  ], [canManage, canCreateCount]);

  return (
    <DataTable
      columns={columns}
      data={data}
      enableGlobalSearch
      searchLabel="Search locations"
      searchValue={tableSearch.searchValue}
      onSearchValueChange={tableSearch.onSearchValueChange}
      stickyColumnIds={["label"]}
      title="Warehouse Location Grid"
      headerToolbarPlacement="below-title"
      subtitle="All locations, including those outside the saved map. Capacity reflects current stock."
      icon={<MapPin size={18} />}
      enableGrouping={true}
      renderMobileCard={({ row }) => {
        const location = row.original;
        const label = displayLocationLabel(displayLocationField(location.label)) ?? "Unmapped location";
        const rack = displayLocationField(location.mapRack) ?? displayLocationField(location.rack);
        const zone = displayLocationField(location.zone);
        const level = displayLocationField(location.mapLevel) ?? displayLocationField(location.level);
        const position = displayLocationField(location.mapPosition) ?? displayLocationField(location.position);
        const type = displayLocationField(location.locationType)?.replaceAll("_", " ") ?? "Not set";
        const capacity = location.maxCbmCapacity == null ? null : Number(location.maxCbmCapacity) - Number(location.occupiedCbm ?? 0);
        return (
          <article key={location.id} data-stacked-row className="min-h-stacked-row space-y-3 rounded-xl border border-border bg-surface p-4 shadow-elevation-1">
            <header className="flex min-w-0 items-start justify-between gap-3 border-b border-border/70 pb-3">
              <div className="min-w-0">
                <p className="font-label text-label-xs font-semibold uppercase tracking-wide text-text-secondary">Location</p>
                <h3 className="mt-1 break-words font-mono text-base font-bold text-brand-navy">{label}</h3>
                <p className="mt-1 text-sm text-text-secondary">{rack ? `Rack ${rack}` : "Not assigned to a rack"}{level && position ? ` · Level ${level}, position ${position}` : ""}{zone ? ` · Zone ${zone}` : ""}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1.5">
                <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${location.isMapped ? "border-blue-200 bg-blue-50 text-blue-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>{location.isMapped ? "Mapped" : "Unmapped"}</span>
                <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${location.isActive ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-100 text-slate-700"}`}>{location.isActive ? "Active" : "Inactive"}</span>
              </div>
            </header>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="min-w-0"><dt className="text-text-secondary">Location type</dt><dd className="mt-0.5 break-words font-semibold capitalize text-text-primary">{type}</dd></div>
              <div className="min-w-0"><dt className="text-text-secondary">Available capacity</dt><dd className="mt-0.5 break-words font-mono font-semibold text-text-primary">{capacity === null ? "Not set" : capacity < 0 ? `${Math.abs(capacity).toFixed(2)} m³ excess` : `${capacity.toFixed(2)} m³`}</dd></div>
            </dl>
            <details className="group border-t border-border/70 pt-2">
              <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 font-label text-label font-semibold text-brand-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">More details</summary>
              <dl className="grid grid-cols-2 gap-3 pt-2 text-sm">
                <div><dt className="text-text-secondary">Max capacity</dt><dd className="mt-0.5 font-mono font-semibold text-text-primary">{location.maxCbmCapacity == null ? "Not set" : `${Number(location.maxCbmCapacity).toFixed(2)} m³`}</dd></div>
                <div><dt className="text-text-secondary">Occupied</dt><dd className="mt-0.5 font-mono font-semibold text-text-primary">{Number(location.occupiedCbm ?? 0).toFixed(2)} m³</dd></div>
              </dl>
            </details>
            <details className="group relative border-t border-border/70 pt-2">
              <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-lg border border-border bg-surface-white px-3 font-label text-label font-semibold text-brand-navy focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">Actions</summary>
              <div className="absolute right-0 top-full z-20 mt-1 flex min-w-48 flex-col gap-1 rounded-xl border border-border bg-surface p-2 shadow-elevation-2">
                {location.isMapped && location.label && <Link href={`/enrollment?tab=locations&view=map&id=${encodeURIComponent(location.id)}`} className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-text-primary hover:bg-background focus-visible:outline-2 focus-visible:outline-primary">Locate on map</Link>}
                <Link href={`/master-data/locations/${location.id}`} className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-text-primary hover:bg-background focus-visible:outline-2 focus-visible:outline-primary">View location details</Link>
                {canCreateCount && <form action={createCycleCountAction} className="px-2"><input type="hidden" name="locationId" value={location.id} /><button type="submit" title="Starts the existing stock-count and reconciliation flow. No quantities change until that workflow is approved and posted." className="inline-flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-semibold text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-primary">Clear location stock</button></form>}
                {canManage && <div className="px-2 py-1"><DeleteMasterRecord target="location" id={location.id} name={label} /></div>}
              </div>
            </details>
          </article>
        );
      }}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <ExportDataButton
            data={data}
            filename="warehouse_locations_grid"
            sheetName="Locations"
            buttonLabel="Export loaded rows"
            columns={[
              { header: "Location Label", key: "label" },
              { header: "Map Rack", format: (r) => r.mapRack ?? r.rack ?? "" },
              { header: "Map Level", format: (r) => r.mapLevel ?? r.level ?? "" },
              { header: "Map Position", format: (r) => r.mapPosition ?? r.position ?? "" },
              { header: "Location Rack Tag", key: "rack" },
              { header: "Type", key: "locationType" },
              { header: "Max CBM", key: "maxCbmCapacity" },
              { header: "Map", format: (r) => r.isMapped ? "Mapped" : "Unmapped" },
              { header: "Occupied CBM", key: "occupiedCbm" },
              { header: "Status", format: (r) => (r.isActive ? "Active" : "Inactive") },
              { header: "Enrolled Date", format: (r) => new Date(r.createdAt).toISOString().split("T")[0] },
            ]}
          />
          {canManage && (
            <>
              <Link
                href="/master-data/locations/bulk"
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-white px-3 text-sm font-semibold text-on-surface shadow-xs transition-colors hover:bg-surface-variant focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
              >
                <Layers size={14} /> Bulk Generate
              </Link>
              <Link
                href="/master-data/locations/new"
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-brand-navy px-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-brand-navy/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2"
              >
                <Plus size={14} /> New Location
              </Link>
            </>
          )}
        </div>
      }
      emptyMessage="No locations found matching the specified filters."
    />
  );
}
