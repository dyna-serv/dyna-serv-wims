/*
 * Adapted from the BoardUI free registry.
 *   Source: https://www.boardui.com/r/pagination.json
 *           (file: components/base/pagination/pagination.tsx)
 *   Fetched: 2026-12-11 with plain `curl`; no BoardUI CLI was run.
 *   Registry item version: the registry JSON carries no version field, so the
 *     fetch date above is the provenance marker. Free tier; the component
 *     licence text is still unrecorded (open item C4 in the slice plan).
 *   Registry dependencies: `button`, `cx`, `template-copy`.
 * Owner: jaime.t.quidit.jr. BoardUI slice 4 (table + pagination).
 *
 * BoardUI's `paginationRange` window algorithm, the `ResizeObserver` compact
 * switch and the controlled `page`/`totalPages`/`onChange` contract are kept
 * as they ship. Deviations, each one deliberate:
 *   1. SIZE. BoardUI's page cells are `size-8` — 32px. ui-ux-design-plan.md §3
 *      puts the minimum at 44px on office surfaces and 56px on floor ones, so
 *      the cells size from --spacing-control-office / --spacing-control-floor
 *      and the text is --text-body-md (16px) rather than BoardUI's 14px.
 *   2. BUTTONS. BoardUI's registry `button` is not copied in. Previous/Next use
 *      the repo's own `components/ui/Button` as slice 7 rebuilt it, which
 *      already enforces the floor tiers (`md` 48px office, clamped up to 56px
 *      when `surface="floor"`), so this component passes its own `surface`
 *      straight through rather than hand-picking sizes.
 *   3. ICONS. `@/components/ui/icons` rather than `@remixicon/react`, so the
 *      app keeps one icon set.
 *   4. `template-copy` (BoardUI's locale/RTL wrapper) is dropped — the app has
 *      no equivalent and it carries no behaviour this component needs.
 *   5. A `rangeLabel` slot was added for the "Showing 1–25 of 248 items"
 *      line the table design proposal (§6) requires.
 *   6. An optional rows-per-page control was added. Both pagination paths use
 *      a native select so the short, fixed list stays direct: no search field
 *      or clear button appears inside the control. Office and floor heights
 *      follow the approved control tiers (data-table-design-proposal §2).
 *
 * Presentation only: which page is current, how many there are and what
 * happens on a change all stay with the caller.
 */

"use client";

import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "@/components/ui/icons";
import { Button } from "./Button";
import { cx } from "@/lib/ui/cx";

export interface PaginationProps {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  /** Page numbers shown on each side of the current page. Default 1. */
  siblingCount?: number;
  /** Control sizing: 44px minimum on office surfaces, 56px on floor ones. */
  surface?: "office" | "floor";
  /** e.g. "Showing 26–50 of 118 items". Rendered beside the controls. */
  rangeLabel?: string;
  /** Rows per page. Pass with `onPageSizeChange` to show the control. */
  pageSize?: number;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  className?: string;
  previousLabel?: string;
  nextLabel?: string;
  "aria-label"?: string;
}

const DOTS = "dots";

function range(start: number, end: number): number[] {
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

function paginationRange(
  current: number,
  total: number,
  sibling: number,
): (number | typeof DOTS)[] {
  // first + last + current + 2*sibling + 2 dots
  const totalPageNumbers = sibling * 2 + 5;
  if (totalPageNumbers >= total) return range(1, total);

  const leftSibling = Math.max(current - sibling, 1);
  const rightSibling = Math.min(current + sibling, total);
  const showLeftDots = leftSibling > 2;
  const showRightDots = rightSibling < total - 2;

  if (!showLeftDots && showRightDots) {
    return [...range(1, 3 + 2 * sibling), DOTS, total];
  }
  if (showLeftDots && !showRightDots) {
    return [1, DOTS, ...range(total - (2 + 2 * sibling), total)];
  }
  return [1, DOTS, ...range(leftSibling, rightSibling), DOTS, total];
}

/** Below this nav width, previous/next drop their labels and siblingCount
 *  clamps to 0, so the row never overflows a narrow container. The threshold
 *  is BoardUI's, raised for the larger cells. */
const COMPACT_WIDTH = 520;

function useIsCompact() {
  const ref = useRef<HTMLElement>(null);
  const [isCompact, setIsCompact] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      setIsCompact(entry.contentRect.width < COMPACT_WIDTH);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return [ref, isCompact] as const;
}

export function Pagination({
  page,
  totalPages,
  onChange,
  siblingCount = 1,
  surface = "office",
  rangeLabel,
  pageSize,
  onPageSizeChange,
  pageSizeOptions = [5, 10, 20, 50],
  className,
  previousLabel = "Previous",
  nextLabel = "Next",
  "aria-label": ariaLabel = "Pagination",
}: PaginationProps) {
  const [navRef, isCompact] = useIsCompact();

  const showPages = totalPages > 1;
  const showPageSize = pageSize !== undefined && onPageSizeChange !== undefined;
  // A single page with nothing else to say needs no footer at all — BoardUI's
  // own behaviour. The rows-per-page control and the range line are still
  // worth showing on their own when a caller supplies them.
  if (!showPages && !showPageSize && !rangeLabel) return null;

  const isFloor = surface === "floor";
  const pages = paginationRange(page, totalPages, isCompact ? 0 : siblingCount);
  const cell = cx(
    "flex shrink-0 items-center justify-center rounded-lg font-body text-body-md",
    isFloor ? "size-floor-control" : "size-office-control",
  );

  return (
    <nav
      ref={navRef}
      aria-label={ariaLabel}
      data-surface={surface}
      className={cx(
        "flex w-full flex-col items-center justify-between gap-3 sm:flex-row",
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-3">
        {/* The range is announced, not just shown: changing page or rows per
         * page rewrites it, and that is the one concise status a screen-reader
         * user gets for the change (data-table-design-proposal §6, §7). */}
        {rangeLabel && (
          <p aria-live="polite" className="font-body text-body-md text-text-secondary">
            {rangeLabel}
          </p>
        )}
        {showPageSize && (
          <select
            aria-label="Rows per page"
            value={pageSize}
            onChange={(event) => onPageSizeChange(Number(event.currentTarget.value))}
            className={cx(
              "h-11 w-28 rounded-lg border border-outline-variant bg-surface-white px-3 font-label text-label font-semibold text-on-surface",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
              surface === "floor" && "h-14 text-body-md",
            )}
          >
            {pageSizeOptions.map((option) => (
              <option key={option} value={option}>
                {option} rows
              </option>
            ))}
          </select>
        )}
      </div>

      <div className={cx("flex items-center gap-2", !showPages && "hidden")}>
        <Button
          variant="secondary"
          surface={surface}
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
          leftIcon={<ChevronLeft size={20} aria-hidden />}
        >
          {isCompact ? undefined : previousLabel}
        </Button>

        <ul className="flex min-w-0 items-center gap-1">
          {pages.map((item, index) =>
            item === DOTS ? (
              <li
                key={`dots-${index}`}
                aria-hidden
                className={cx(cell, "text-text-secondary")}
              >
                …
              </li>
            ) : (
              <li key={item}>
                <button
                  type="button"
                  aria-label={`Go to page ${item}`}
                  aria-current={item === page ? "page" : undefined}
                  onClick={() => onChange(item)}
                  className={cx(
                    cell,
                    "outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                    // §12: floor surfaces get press feedback, not hover —
                    // a gloved hand on a handheld never hovers.
                    "motion-safe:transition-transform motion-safe:duration-100 motion-safe:active:scale-[0.97]",
                    item === page
                      ? "bg-primary font-semibold text-white"
                      : "border border-border bg-surface text-text-primary",
                    item !== page && !isFloor && "hover:bg-background",
                  )}
                >
                  {item}
                </button>
              </li>
            ),
          )}
        </ul>

        <Button
          variant="secondary"
          surface={surface}
          aria-label="Next page"
          disabled={page >= totalPages}
          onClick={() => onChange(page + 1)}
          rightIcon={<ChevronRight size={20} aria-hidden />}
        >
          {isCompact ? undefined : nextLabel}
        </Button>
      </div>
    </nav>
  );
}
