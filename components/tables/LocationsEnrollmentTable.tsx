"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { MapPin, MapPinned, Plus, Layers, Pencil } from "@/components/ui/icons";
import { DataTable } from "./DataTable";
import type { LocationMapRow } from "@/lib/db/queries/locations";
import { ExportDataButton } from "@/components/shared/ExportDataButton";
import { useEnrollmentTableSearch } from "./useEnrollmentTableSearch";

export function LocationsEnrollmentTable({
  data,
  canManage = false,
  search = "",
}: {
  data: LocationMapRow[];
  canManage?: boolean;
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
      cell: (info) => (
        <span className="font-mono font-bold text-brand-navy">{String(info.getValue() ?? "—")}</span>
      ),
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
            {canManage && (
              <Link
                href={`/master-data/locations/${encodeURIComponent(loc.id)}/edit`}
                aria-label={`Edit location ${loc.label ?? "location"}`}
                title="Edit location"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-text-grey transition-colors hover:bg-brand-navy/5 hover:text-brand-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
              >
                <Pencil size={15} aria-hidden="true" />
              </Link>
            )}
            {!canManage && (
              <button
                type="button"
                disabled
                aria-label={`Edit location ${loc.label ?? "location"} requires administrator access`}
                title="Location editing requires administrator access."
                className="inline-flex h-9 w-9 cursor-not-allowed items-center justify-center rounded-lg text-text-grey/50"
              >
                <Pencil size={15} aria-hidden="true" />
              </button>
            )}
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
          </div>
        );
      },
    },
  ], [canManage]);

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
      initialGrouping={["rack"]}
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
