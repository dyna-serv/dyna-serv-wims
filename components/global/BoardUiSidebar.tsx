// BoardUI sidebar — trimmed adaptation for the Dyna-Serv shell.
//
// Source:   https://www.boardui.com/r/sidebar.json
//           (file `components/application/dashboard/dashboard-sidebar.tsx`)
// Fetched:  2026-12-11
// Registry: shadcn registry-item schema (https://ui.shadcn.com/schema/registry-item.json);
//           BoardUI publishes no registry version field, so the fetch date is
//           the pin (decision C5, revision-log.md 2026-12-11).
// Licence:  free tier only until the component licence text is recorded (C4).
//
// The registry item is a ~62 KB dashboard sidebar carrying Home/Chat/Team
// tabs, a team menu, a user menu, a settings modal, a theme toggle and a
// template-copy localiser, and it pulls in 13 further registry items. None of
// that is wanted here: this repo already owns its navigation registry, role
// filtering, active-route matching, keyboard shortcuts and user card
// (`components/global/ShellNavigation.tsx`, `lib/shell/*`). Per the slice plan
// we therefore trim the item to its panel and nav-row *styling* and keep our
// own behaviour, rather than copying the monolith (boardui-slice-plan.md,
// slice 2; boardui-sidebar-slice-handoff.md "What was learned").
//
// What is kept from the registry source, 1:1 in shape:
//  - the floating panel: rounded, hairline white border, secondary-surface
//    fill, `shadow-sidebar`
//  - the nav row: `rounded-2lg`, icon + label + trailing slot, the selected
//    row's `shadow-nav-selected` ring, the `hover` fill on idle rows
//  - the collapsible label slot that shrinks away when the rail closes
//
// What is deliberately changed:
//  1. **No gradient on the selected row.** The registry fills it with
//     `bg-linear-to-b from-accent-500 to-accent-600`. The brand system
//     disallows gradients on application surfaces (ui-ux-design-plan.md §9,
//     enforced in `app/globals.css`), so the selected row uses the brand-blue
//     tint plus the accent ring and a solid rail marker instead — which also
//     keeps the non-colour active signal required by spec 05 R3.7.
//  2. **No blur.** The registry's collapse effect is
//     `max-w-0 opacity-0 blur-[3px]`. Blur/glass is disallowed on floor
//     surfaces and the project runs one visual style across floor and office
//     (revision-log.md 2026-12-11), so the slot animates on max-width and
//     opacity only, and respects `prefers-reduced-motion`.
//  3. **Sizes raised to our floor rules.** BoardUI rows are 36px with 14px
//     type. Office rows stay at the approved 44px target; floor surfaces use
//     56px targets and 16px type (ui-ux-design-plan.md §3).
//  4. **No literal black.** The registry's drop-shadow SVG filter, whose
//     flood colour is hard-coded black, is not copied at all; the
//     one shadow we take (`--shadow-sidebar`) is declared as a token in
//     `app/globals.css`.
//  5. React Aria tooltips, `@remixicon/react` icons and the `template-copy`
//     localiser are not copied: the shell already has its own tooltip, its own
//     brand icon set and no localiser.

"use client";

import type { ReactNode } from "react";
import { cx, sortCx } from "@/lib/ui/cx";

/**
 * Panel, row and label styling shared by the office/party desktop sidebar, the
 * narrow-screen navigation sheet and the floor bottom tab bar, so all three
 * carry the same tokens (colours, type family, radii, borders, shadows).
 */
export const boardUiSidebar = sortCx({
  /** The fixed office/party panel. */
  panel:
    "flex flex-col overflow-hidden border-r border-border bg-surface shadow-sidebar",

  /** The floor bottom tab bar and the narrow-screen sheet use the same surface. */
  floorPanel:
    "flex items-stretch justify-around gap-1 overflow-hidden border border-border bg-surface p-1.5 shadow-elevation-2",
  sheetPanel:
    "flex w-full flex-col overflow-hidden border-t border-border bg-surface shadow-sidebar",

  /**
   * A primary navigation row, in its expanded (office) form.
   *
   * The same row style is reused by the floor navigation sheet, so the idle
   * row carries a press state as well as a hover state: floor surfaces get
   * immediate press feedback and never depend on hover
   * (ui-ux-design-plan.md §12). Text stays on the text tokens — brand blue
   * is carried by the fill, the ring, the rail marker and the icon (§6).
   */
  row: {
    base:
      "group relative flex items-center gap-2 overflow-hidden rounded-2lg px-2 font-label font-semibold transition-[background-color,color] duration-200 ease-out motion-reduce:transition-none focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary",
    selected:
      "bg-primary/8 text-text-primary shadow-nav-selected before:absolute before:left-0 before:top-1/2 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-full before:bg-primary before:content-['']",
    idle: "text-text-primary hover:bg-primary/5 active:bg-primary/10",
  },

  /** The icon slot inside a row. */
  icon: {
    selected: "text-primary",
    idle: "text-text-secondary group-hover:text-primary",
  },

  /**
   * The collapsed rail's icon-only row. BoardUI's 36px square, raised to the
   * 44px office target. The rail is office chrome only (the floor tier never
   * renders the sidebar), so a hover fill is an acceptable affordance here.
   */
  railRow:
    "group relative mx-auto flex h-11 w-11 items-center justify-center rounded-2lg transition-[background-color,color] duration-200 ease-out motion-reduce:transition-none focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary",

  /** Section heading above a group of rows. */
  groupLabel:
    "flex items-center gap-3 font-label font-bold uppercase tracking-[0.14em] text-text-secondary",
});

/**
 * Collapsible label/badge slot: fades and shrinks away when the rail closes.
 * The row and its icon stay pinned, so nothing jumps to centre.
 *
 * The registry's `blur-[3px]` is dropped (see note 2 above).
 */
export function SidebarCollapsible({
  collapsed,
  children,
  className,
}: {
  collapsed: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      aria-hidden={collapsed || undefined}
      className={cx(
        "flex min-w-0 items-center overflow-hidden transition-[max-width,opacity] duration-300 ease-in-out motion-reduce:transition-none",
        collapsed ? "max-w-0 opacity-0" : "max-w-full opacity-100",
        className,
      )}
    >
      {children}
    </span>
  );
}
