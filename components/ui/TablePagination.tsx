"use client";

import React from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "@/components/ui/icons";

export interface TablePaginationProps {
  // Option 1: 0-indexed TanStack style
  pageIndex?: number;
  pageCount?: number;
  totalCount?: number;
  canPreviousPage?: boolean;
  canNextPage?: boolean;

  // Option 2: 1-indexed style
  currentPage?: number;
  totalPages?: number;
  totalItems?: number;

  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  resetPageOnSizeChange?: boolean;
  pageSizeOptions?: number[];
  itemLabel?: string;
  mobilePageInfoBesidePageSize?: boolean;
  className?: string;
}

export function TablePagination({
  pageIndex,
  pageCount,
  totalCount,
  canPreviousPage,
  canNextPage,
  currentPage: propCurrentPage,
  totalPages: propTotalPages,
  totalItems: propTotalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  resetPageOnSizeChange = true,
  pageSizeOptions = [5, 10, 20, 50],
  itemLabel,
  mobilePageInfoBesidePageSize = false,
  className = "",
}: TablePaginationProps) {
  // Determine indexing mode
  const is0Indexed = pageIndex !== undefined;
  const currentPage = is0Indexed ? pageIndex + 1 : (propCurrentPage ?? 1);
  const totalItems = totalCount !== undefined ? totalCount : (propTotalItems ?? 0);
  const totalPages =
    pageCount !== undefined
      ? Math.max(pageCount, 1)
      : Math.max(propTotalPages ?? (Math.ceil(totalItems / (pageSize || 1)) || 1), 1);

  const hasPrev = canPreviousPage !== undefined ? canPreviousPage : currentPage > 1;
  const hasNext = canNextPage !== undefined ? canNextPage : currentPage < totalPages;

  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(currentPage * pageSize, totalItems);

  const handlePageClick = (p1Indexed: number) => {
    if (is0Indexed) {
      onPageChange(p1Indexed - 1);
    } else {
      onPageChange(p1Indexed);
    }
  };

  // Generate page numbers to display with smart ellipsis
  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    if (totalPages <= 5) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      if (currentPage <= 3) {
        pages.push(1, 2, 3, 4, "...", totalPages);
      } else if (currentPage >= totalPages - 2) {
        pages.push(1, "...", totalPages - 3, totalPages - 2, totalPages - 1, totalPages);
      } else {
        pages.push(1, "...", currentPage - 1, currentPage, currentPage + 1, "...", totalPages);
      }
    }
    return pages;
  };

  if (totalItems === 0) return null;

  return (
    <div
      className={`[&_button]:focus-visible:ring-2 [&_button]:focus-visible:ring-primary [&_button]:focus-visible:ring-offset-2 mt-4 grid w-full min-w-0 grid-cols-1 items-center gap-3 rounded-xl bg-background px-3 py-3 text-xs [[data-surface=floor]_&]:text-body-md font-body text-slate-600 dark:bg-zinc-950/40 dark:text-zinc-400 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-4 ${className}`}
    >
      {/* ── Left: Range Information & Page Size Selector ──────────────── */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className="whitespace-nowrap font-mono text-xs [[data-surface=floor]_&]:text-body-md">
          {itemLabel ? (
            <>Showing <strong className="text-slate-900 dark:text-zinc-100">{startItem}–{endItem}</strong> of{" "}
              <strong className="text-slate-900 dark:text-zinc-100">{totalItems}</strong> {itemLabel}</>
          ) : (
            <>Showing <strong className="text-slate-900 dark:text-zinc-100">{startItem}</strong> to{" "}
              <strong className="text-slate-900 dark:text-zinc-100">{endItem}</strong> of{" "}
              <strong className="text-slate-900 dark:text-zinc-100">{totalItems}</strong> entries</>
          )}
        </span>

        {onPageSizeChange && (
          <div className="flex shrink-0 items-center gap-2 font-label text-xs [[data-surface=floor]_&]:text-body-md">
            <span className="whitespace-nowrap text-text-grey">Per page</span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(event) => {
                const newSize = Number(event.target.value);
                onPageSizeChange(newSize);
                if (is0Indexed && resetPageOnSizeChange) {
                  onPageChange(0);
                } else if (!is0Indexed && resetPageOnSizeChange) {
                  onPageChange(1);
                }
              }}
              className="h-10 min-w-28 rounded-lg border border-border bg-surface-white px-3 pr-8 font-mono text-xs font-bold text-on-surface focus:border-primary focus:outline-hidden focus:ring-1 focus:ring-primary"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt} rows
                </option>
              ))}
            </select>
            {mobilePageInfoBesidePageSize && <span className="shrink-0 px-1 font-mono text-xs font-bold text-slate-900 dark:text-zinc-100 sm:hidden">{currentPage} / {totalPages || 1}</span>}
          </div>
        )}
      </div>

      {/* ── Right: Navigation Controls ─────────────────────────────────── */}
      <div className="flex min-w-0 items-center justify-start gap-1 sm:justify-end">
        {/* First Page */}
        <button
          type="button"
          onClick={() => handlePageClick(1)}
          disabled={!hasPrev}
          aria-label="First page"
          className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
        >
          <ChevronsLeft size={15} />
        </button>

        {/* Previous Page */}
        <button
          type="button"
          onClick={() => handlePageClick(currentPage - 1)}
          disabled={!hasPrev}
          aria-label="Previous page"
          className="flex h-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 font-label text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700 sm:px-2.5"
        >
          <ChevronLeft size={14} />
          <span className="hidden sm:inline">Prev</span>
        </button>

        {/* Page Number Pills (Desktop) */}
        <div className="hidden shrink-0 items-center gap-1 sm:flex">
          {getPageNumbers().map((page, idx) => {
            if (page === "...") {
              return (
                <span key={`ellipsis-${idx}`} className="px-0.5 text-slate-400 font-mono">
                  ...
                </span>
              );
            }
            const pageNum = Number(page);
            const isCurrent = pageNum === currentPage;
            return (
              <button
                key={`page-btn-${pageNum}-${idx}`}
                type="button"
                onClick={() => handlePageClick(pageNum)}
                className={`flex size-9 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold transition-all ${
                  isCurrent
                    ? "bg-brand-navy dark:bg-blue-600 text-white"
                    : "border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-700"
                }`}
              >
                {page}
              </button>
            );
          })}
        </div>

        {/* Current Page Badge (Mobile) */}
        <span className={`${mobilePageInfoBesidePageSize ? "hidden" : "sm:hidden"} px-2 font-mono text-xs font-bold text-slate-900 dark:text-zinc-100`}>
          {currentPage} / {totalPages || 1}
        </span>

        {/* Next Page */}
        <button
          type="button"
          onClick={() => handlePageClick(currentPage + 1)}
          disabled={!hasNext}
          aria-label="Next page"
          className="flex h-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 font-label text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700 sm:px-2.5"
        >
          <span className="hidden sm:inline">Next</span>
          <ChevronRight size={14} />
        </button>

        {/* Last Page */}
        <button
          type="button"
          onClick={() => handlePageClick(totalPages)}
          disabled={!hasNext}
          aria-label="Last page"
          className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
        >
          <ChevronsRight size={15} />
        </button>
      </div>
    </div>
  );
}
