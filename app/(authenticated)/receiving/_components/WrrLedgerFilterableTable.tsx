"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowRight, FileSpreadsheet } from "@/components/ui/icons";
import { DataTable } from "@/components/tables/DataTable";
import type { IncomingLedgerRow } from "@/lib/db/queries/receiving";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

export function WrrLedgerFilterableTable({ rows, total }: { rows: IncomingLedgerRow[]; total: number }) {
  const { formatDateMedium, formatTime } = useFormatSettings();
  const columns = useMemo<ColumnDef<IncomingLedgerRow, unknown>[]>(() => [
    { accessorKey: "itemCode", header: "Item", meta: { filterVariant: "text", filterLabel: "Item" }, cell: ({ row }) => <div className="min-w-36"><div className="font-semibold text-on-surface">{row.original.itemCode} · {row.original.itemName}</div><div className="font-mono text-xs text-text-grey">Lot {row.original.lotNumber}</div></div> },
    { accessorKey: "createdAt", header: "Date / time", meta: { filterVariant: "date-range", filterLabel: "Date" }, cell: ({ getValue }) => { const date = new Date(getValue() as Date); return <div className="whitespace-nowrap"><div className="font-medium">{formatDateMedium(date)}</div><div className="text-xs text-text-grey">{formatTime(date)}</div></div>; } },
    { accessorKey: "movementType", header: "Movement", meta: { filterVariant: "multi-select", filterLabel: "Movement", filterOptions: [{ label: "Receiving", value: "receiving" }, { label: "Putaway", value: "putaway" }] }, cell: ({ getValue }) => String(getValue()) === "putaway" ? "Putaway" : "Receiving" },
    { accessorKey: "qty", header: "Quantity", cell: ({ row }) => <span className="font-mono">{row.original.qty} {row.original.uom ?? ""}</span> },
    { accessorKey: "locationLabel", header: "To location", cell: ({ getValue }) => String(getValue() ?? "—") },
    { accessorKey: "wrrNumber", header: "WRR", meta: { filterVariant: "text", filterLabel: "WRR" }, cell: ({ row }) => row.original.wrrNumber && row.original.wrrId ? <Link className="inline-flex items-center gap-1 font-mono font-semibold text-brand-navy hover:underline" href={`/receiving/${row.original.wrrId}`}>{row.original.wrrNumber}<ArrowRight size={12} /></Link> : row.original.wrrNumber ?? "—" },
    { accessorKey: "organizationName", header: "Organization", meta: { filterVariant: "text", filterLabel: "Organization" }, cell: ({ row }) => <span>{row.original.organizationName ?? "—"}{row.original.organizationCode ? ` (${row.original.organizationCode})` : ""}</span> },
    { accessorKey: "conformance", header: "Conformance", cell: ({ getValue }) => String(getValue() ?? "—").replaceAll("_", " ") },
    { accessorKey: "performedByName", header: "Performed by", cell: ({ getValue }) => String(getValue() ?? "—") },
    { accessorKey: "ciplReference", header: "CIPL reference", cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue() ?? "—")}</span> },
    { accessorKey: "transactionNumber", header: "Transaction #", cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
  ], [formatDateMedium, formatTime]);

  return (
    <DataTable
      columns={columns}
      data={rows}
      stickyColumnIds={["itemCode"]}
      title="Incoming Transaction Ledger"
      subtitle={`Read-only committed receiving and putaway movements. Showing ${rows.length} of ${total} matching transactions.`}
      icon={<FileSpreadsheet size={18} />}
      initialSorting={[{ id: "createdAt", desc: true }]}
      emptyMessage="No incoming transactions found for these filters."
    />
  );
}
