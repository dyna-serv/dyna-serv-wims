"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "./DataTable";
import type { LocationInventoryRow } from "@/lib/db/queries/locations";
import type { LocationLedgerRow, PartyLedgerRow } from "@/lib/db/queries/ledgers";

type FormattedPartyLedgerRow = PartyLedgerRow & { formattedCreatedAt: string };
type FormattedLocationLedgerRow = LocationLedgerRow & { formattedCreatedAt: string };

const partyLedgerColumns: ColumnDef<FormattedPartyLedgerRow, unknown>[] = [
  {
    accessorKey: "reference",
    header: "Reference",
    enableSorting: false,
    cell: ({ getValue }) => <span className="font-mono font-semibold">{String(getValue() ?? "Not recorded")}</span>,
  },
  {
    accessorKey: "partyRole",
    header: "Role",
    enableSorting: false,
    cell: ({ getValue }) => <span className="capitalize">{String(getValue()).replace(/_/g, " ")}</span>,
  },
  {
    accessorKey: "movementType",
    header: "Type",
    enableSorting: false,
    cell: ({ getValue }) => <span className="capitalize">{String(getValue()).replace(/_/g, " ")}</span>,
  },
  {
    accessorKey: "quantity",
    header: "Qty",
    enableSorting: false,
    meta: { align: "right" },
    cell: ({ getValue }) => <span className="font-mono">{String(getValue())}</span>,
  },
  {
    accessorKey: "formattedCreatedAt",
    header: "Timestamp",
    enableSorting: false,
  },
];

const locationInventoryColumns: ColumnDef<LocationInventoryRow, unknown>[] = [
  {
    accessorKey: "itemCode",
    header: "Item",
    cell: ({ row }) => (
      <div className="min-w-40">
        <p className="font-mono font-bold text-brand-navy">{row.original.itemCode}</p>
        <p className="mt-0.5 max-w-64 whitespace-normal text-text-grey">{row.original.itemName}</p>
      </div>
    ),
  },
  {
    accessorKey: "lotNumber",
    header: "Lot",
    cell: ({ getValue }) => <span className="font-mono">{String(getValue())}</span>,
  },
  {
    id: "piecesBoxes",
    accessorFn: (row) => `${row.qtyRemaining} / ${row.boxesRemaining}`,
    header: "Pieces / Boxes",
    meta: { align: "right" },
    cell: ({ row }) => <span className="font-mono">{row.original.qtyRemaining.toLocaleString()} / {row.original.boxesRemaining.toLocaleString()}</span>,
  },
  {
    accessorKey: "occupiedCbm",
    header: "CBM",
    meta: { align: "right" },
    cell: ({ getValue }) => <span className="font-mono">{Number(getValue()).toFixed(2)}</span>,
  },
];

const locationLedgerColumns: ColumnDef<FormattedLocationLedgerRow, unknown>[] = [
  {
    accessorKey: "reference",
    header: "Reference",
    enableSorting: false,
    cell: ({ getValue }) => <span className="font-mono font-semibold">{String(getValue() ?? "Not recorded")}</span>,
  },
  {
    accessorKey: "direction",
    header: "Direction",
    enableSorting: false,
    cell: ({ getValue }) => {
      const direction = getValue();
      return (
        <span className={`inline-flex items-center rounded-full px-2 py-0.5 font-label text-label ${direction === "in" ? "bg-status-available/10 text-status-available" : "bg-status-pending/10 text-status-pending"}`}>
          {direction === "in" ? "In" : "Out"}
        </span>
      );
    },
  },
  {
    accessorKey: "movementType",
    header: "Type",
    enableSorting: false,
    cell: ({ getValue }) => <span className="capitalize">{String(getValue()).replace(/_/g, " ")}</span>,
  },
  {
    accessorKey: "quantity",
    header: "Qty",
    enableSorting: false,
    meta: { align: "right" },
    cell: ({ getValue }) => <span className="font-mono">{String(getValue())}</span>,
  },
  {
    accessorKey: "formattedCreatedAt",
    header: "Timestamp",
    enableSorting: false,
  },
];

export function PartyTransactionLedgerTable({ rows, total }: { rows: FormattedPartyLedgerRow[]; total: number }) {
  return (
    <DataTable
      columns={partyLedgerColumns}
      data={rows}
      showHeader={false}
      sourceTotalCount={total}
      title="Transaction Ledger"
      enableGlobalSearch={false}
      enablePagination={false}
      stickyColumnIds={["reference"]}
      emptyMessage="No transactions have been recorded yet."
    />
  );
}

export function LocationInventoryDataTable({ rows }: { rows: LocationInventoryRow[] }) {
  return (
    <DataTable
      columns={locationInventoryColumns}
      data={rows}
      showHeader={false}
      title="Items stored here"
      subtitle="Live stock grouped by item and lot."
      enableGlobalSearch={false}
      enablePagination={false}
      stickyColumnIds={["itemCode"]}
      emptyMessage="No inventory is stored at this location."
    />
  );
}

export function LocationMovementLedgerTable({ rows, total }: { rows: FormattedLocationLedgerRow[]; total: number }) {
  return (
    <DataTable
      columns={locationLedgerColumns}
      data={rows}
      showHeader={false}
      sourceTotalCount={total}
      title="Movement Ledger"
      subtitle="All inventory movements in or out of this location."
      enableGlobalSearch={false}
      enablePagination={false}
      stickyColumnIds={["reference"]}
      emptyMessage="No movements have been recorded yet."
    />
  );
}
