/*
 * BoardUI slice 4 proving ground: the one feature-level table the slice
 * touches. It keeps its own native `<table>` markup — the shared appearance
 * arrives through the `bui-table` class, exactly as it now does for
 * `components/tables/DataTable.tsx`. No second table component is involved
 * (data-table-design-proposal-2026-12-03.md §1), and the elements keep their
 * implicit table roles (§6).
 *
 * Only the presentation changed. The orders array, the page/page-size state
 * and the slice that turns them into a page of rows are untouched.
 */
"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { ListChecks, FileText } from "@/components/ui/icons";
import { Pagination } from "@/components/ui/pagination";

type OrderStatus = "allocated" | "picked" | "dispatched";

export interface OrderRow {
  id: string;
  pickListNumber: string;
  date: string;
  itemsCount: number;
  status: OrderStatus;
}

const STATUS_CLASSES: Record<OrderStatus, string> = {
  allocated: "bg-status-pending/10 text-status-pending",
  picked: "bg-status-pending/10 text-status-pending",
  dispatched: "bg-status-available/10 text-status-available",
};

const STATUS_LABELS: Record<OrderStatus, string> = {
  allocated: "ALLOCATED",
  picked: "PICKED",
  dispatched: "DISPATCHED",
};

interface PortalOrdersTableProps {
  orders: OrderRow[];
}

export function PortalOrdersTable({ orders }: PortalOrdersTableProps) {
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);

  const totalCount = orders.length;
  const pageCount = Math.ceil(totalCount / pageSize) || 1;
  const pagedOrders = useMemo(() => {
    return orders.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize);
  }, [orders, pageIndex, pageSize]);

  if (orders.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
        <ListChecks size={40} className="text-text-grey" aria-hidden="true" />
        <p className="font-body text-body-md text-text-grey">No orders found.</p>
        <p className="font-body text-body-sm text-text-grey">
          Orders appear here once pick lists have been committed for your account.
        </p>
      </div>
    );
  }

  const firstRow = pageIndex * pageSize + 1;
  const lastRow = Math.min((pageIndex + 1) * pageSize, totalCount);

  return (
    <>
      <div className={`overflow-x-auto ${pageSize > 25 ? "wims-large-page-scroll" : ""}`} role={pageSize > 25 ? "region" : undefined} aria-label="Your orders table rows" tabIndex={pageSize > 25 ? 0 : undefined}>
        <table className="bui-table">
          <caption className="sr-only">Your orders</caption>
          <thead>
            <tr>
              <th scope="col">Pick List #</th>
              <th scope="col">Date</th>
              <th scope="col" data-numeric>
                Items
              </th>
              <th scope="col">Status</th>
              {/* An action column carries no visible heading, but it still
                * needs a name for anyone reading the table by its headers. */}
              <th scope="col">
                <span className="sr-only">Documents</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {pagedOrders.map((order) => (
              <tr key={order.id}>
                <th scope="row" className="font-mono text-mono-md text-on-surface">
                  {order.pickListNumber}
                </th>
                <td>{order.date}</td>
                <td data-numeric className="font-mono text-mono-md text-on-surface">
                  {order.itemsCount}
                </td>
                <td>
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 font-label text-label uppercase tracking-wider ${STATUS_CLASSES[order.status]}`}
                  >
                    {STATUS_LABELS[order.status]}
                  </span>
                </td>
                <td>
                  {order.status === "dispatched" ? (
                    <Link
                      href="/portal/documents"
                      className="inline-flex h-office-control items-center gap-2 rounded border border-outline-variant/30 px-4 font-label text-label text-on-surface hover:bg-surface-light-grey focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary motion-safe:transition-transform motion-safe:duration-100 motion-safe:active:scale-[0.97]"
                    >
                      <FileText size={16} aria-hidden="true" />
                      Documents
                    </Link>
                  ) : (
                    // A bare dash is ambiguous here: it means "no documents
                    // yet, because this order is not dispatched", not "unknown".
                    <span className="font-body text-body-sm text-text-grey">
                      Not available yet
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="border-t border-outline-variant/30 p-4">
        <Pagination
          page={pageIndex + 1}
          totalPages={pageCount}
          onChange={(nextPage) => setPageIndex(nextPage - 1)}
          rangeLabel={`Showing ${firstRow}–${lastRow} of ${totalCount} orders`}
          pageSize={pageSize}
          onPageSizeChange={(newPageSize) => {
            setPageSize(newPageSize);
            setPageIndex(0);
          }}
        />
      </div>
    </>
  );
}
