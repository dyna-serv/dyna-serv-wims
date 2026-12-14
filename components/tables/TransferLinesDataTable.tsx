"use client";

import type { ColumnDef } from "@tanstack/react-table";
import type { TransferLineRow } from "@/lib/db/queries/transfers";
import { DataTable } from "./DataTable";

const statusLabels: Record<string, string> = {
  pending: "PENDING",
  in_transit: "IN TRANSIT",
  completed: "COMPLETED",
  cancelled: "CANCELLED",
};

const statusClasses: Record<string, string> = {
  pending: "bg-status-neutral/10 text-status-neutral",
  in_transit: "bg-status-pending/10 text-status-pending",
  completed: "bg-status-available/10 text-status-available",
  cancelled: "bg-status-held/10 text-status-held",
};

const columns: ColumnDef<TransferLineRow, unknown>[] = [
  {
    accessorKey: "lotId",
    header: "Lot ID",
    cell: ({ getValue }) => <span className="font-mono">{String(getValue())}</span>,
  },
  {
    accessorKey: "itemId",
    header: "Item ID",
    cell: ({ getValue }) => <span className="font-mono">{String(getValue())}</span>,
  },
  {
    accessorKey: "qtyRequested",
    header: "Qty Requested",
    meta: { align: "right" },
    cell: ({ getValue }) => <span className="font-mono">{String(getValue())}</span>,
  },
  {
    accessorKey: "qtyTransferred",
    header: "Qty Transferred",
    meta: { align: "right" },
    cell: ({ getValue }) => <span className="font-mono">{String(getValue())}</span>,
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ getValue }) => {
      const status = String(getValue());
      return <span className={`inline-flex items-center rounded-full px-2 py-0.5 font-label text-label uppercase ${statusClasses[status] ?? "bg-status-neutral/10 text-status-neutral"}`}>{statusLabels[status] ?? status.toUpperCase()}</span>;
    },
  },
];

export function TransferLinesDataTable({ rows }: { rows: TransferLineRow[] }) {
  return (
    <DataTable
      columns={columns}
      data={rows}
      showHeader={false}
      enableGlobalSearch={false}
      enablePagination={false}
      stickyColumnIds={["lotId"]}
      emptyMessage="No lines are available for this transfer."
    />
  );
}
