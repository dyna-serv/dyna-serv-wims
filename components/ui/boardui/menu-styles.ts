/**
 * BoardUI — shared menu-surface recipe for Select and Dropdown.
 *
 * Source: https://www.boardui.com/r/dropdown.json (file
 *         `components/base/dropdown/menu-styles.ts`)
 * Fetched: 2026-12-11 with plain `curl`; the BoardUI CLI was not run.
 * Registry version: the BoardUI registry publishes no version field — its
 *         items declare `$schema: https://ui.shadcn.com/schema/registry-item.json`
 *         under registry `boardui` (https://www.boardui.com/r/registry.json).
 *         The copy is pinned instead by the fetched file's SHA-256 prefix
 *         7f6a77125b570fd5.
 * Licence: free registry path only (amendment decision C4 — the component
 *         licence text is still not recorded).
 * Owner:  jaime.t.quidit.jr — BoardUI adoption slice 3.
 *
 * Deviations from the fetched source, all required by
 * specs/00-steering/ui-ux-design-plan.md and the slice plan's standing rules:
 *
 *   - §3/§13. The source's 2px entering/exiting blur (an arbitrary-value blur
 *     utility on the panel) is dropped, as is Select's `ScrollFade` overlay.
 *     The guide disallows glass outright. Fade and scale remain, so the panel
 *     still animates.
 *   - §3. Rows and triggers take `min-h-office-control` (44px) or
 *     `min-h-floor-control` (56px) and 16px text. BoardUI's own trigger
 *     measures 38px and its rows 36px, both at 14px (measured in a browser
 *     for this slice; the spike could not confirm the trigger).
 *   - §12. Floor surfaces get press feedback and no hover state: a tap either
 *     never paints hover or leaves it stuck. Office surfaces keep hover and
 *     gain the same press state. Same precedent as
 *     components/floor/FloorActionButton.tsx.
 *   - §12/§13. Every transition carries a `motion-reduce:` stand-down; this
 *     repo has no global prefers-reduced-motion rule.
 *   - §7/§13. Labels follow the surface too: the 14px label role is
 *     office-only, floor labels are 16px. The label role is Inter Bold.
 *   - §9/§10. BoardUI's `rounded-2lg` becomes `rounded-lg`, the 12px step the
 *     guide names for dropdown menus, and the panel sits on the single
 *     documented floating-surface elevation (`shadow-elevation-1`).
 *   - BoardUI's own colour token names (`background-primary-default`,
 *     `border-button-default`, `dropdown-item-hover-background`,
 *     `shadow-dropdown`) are replaced by this app's existing tokens directly,
 *     rather than by a per-component alias layer: the palette already carries
 *     two names for several of these values and a third would hide what a
 *     call site actually paints.
 */

/** A control's surface decides its touch target, press feedback and label
 *  size — not its colours. Same design style on mobile and desktop (Product
 *  Owner, 2026-12-11); only those things differ. */
export type MenuSurface = "office" | "floor";

/** 44px office / 56px floor, per ui-ux-design-plan.md §3. */
export const MENU_CONTROL_MIN_HEIGHT: Record<MenuSurface, string> = {
  office: "min-h-office-control",
  floor: "min-h-floor-control",
};

export const MENU_POPOVER_SURFACE = [
  // The menu rung of the slice 9 stacking ladder: above --z-modal, so menus
  // opened inside a Modal or Drawer render over it rather than behind its
  // backdrop, and below --z-tooltip, because a menu row can carry a tooltip.
  // Slice 3 wrote this as a bare `z-110`; the ladder is in app/globals.css.
  // The viewport inset is two floor paddings (§9), not a loose 32px.
  "z-(--z-menu) max-w-[calc(100vw_-_2_*_var(--spacing-floor-padding))] overflow-y-auto",
  "rounded-lg border border-border bg-surface p-2.5 shadow-elevation-1",
  "transition duration-150 ease-out motion-reduce:transition-none",
  // Fade and scale only — the source's 2px blur is dropped (see above).
  "data-[entering]:opacity-0 data-[entering]:scale-95",
  "data-[exiting]:opacity-0 data-[exiting]:scale-95",
  "motion-reduce:data-[entering]:scale-100 motion-reduce:data-[exiting]:scale-100",
  "data-[placement=bottom]:origin-top-left rtl:data-[placement=bottom]:origin-top-right data-[placement=top]:origin-bottom-left rtl:data-[placement=top]:origin-bottom-right",
  "data-[placement=left]:origin-right data-[placement=right]:origin-left",
].join(" ");

/** 264px: the source's 266px rounded to the guide's 8px base unit (§9). */
export const MENU_POPOVER_WIDTH = "w-[264px]";

/**
 * BoardUI's compact panel: tighter padding, same 12px radius the guide gives
 * dropdown menus. Unlike the source, compact rows keep their full touch
 * height — only the horizontal padding tightens, because a 36px row is
 * unreachable on a glove-and-scanner screen.
 */
export const MENU_POPOVER_COMPACT = "p-1";

export const MENU_ITEM_COMPACT = "px-2";

/**
 * `DropdownDivider` bleeds through the default p-2.5 panel; in the compact
 * panel it bleeds through p-1 and sits in the rows' 4px gap on each side.
 */
export const MENU_DIVIDER_COMPACT = "-mx-1 my-0";

export const MENU_ITEMS_CONTAINER = "flex w-full flex-col gap-1 outline-none";

/** Row base: layout, type and the focus ring §13 requires on every
 *  interactive element. Press and hover come from `menuItemFeedback`. */
export const MENU_ITEM = [
  "flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-start",
  "font-body text-body-md text-text-primary outline-none",
  "transition-colors duration-150 ease-out motion-reduce:transition-none",
].join(" ");

/** The ring, stated separately so Select can put it on React Aria's
 *  `isFocusVisible` state rather than on the CSS pseudo-class, which does not
 *  match when React Aria moves DOM focus on pointer movement. */
export const MENU_FOCUS_RING = "ring-2 ring-primary ring-inset";

export const MENU_ITEM_FOCUS_VISIBLE =
  "focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset";

/** The current selection. Deliberately not a ring: the ring means focus, so a
 *  keyboard user can still tell which row they are on inside a list that
 *  already has one selected. */
export const MENU_ITEM_ACTIVE = "bg-accent-indigo-50 font-semibold";

/**
 * Hover is office-only (§12: floor surfaces have no hover behaviour); the
 * press state is on both, because a mouse user gets the same confirmation a
 * thumb does.
 */
export function menuItemFeedback(surface: MenuSurface): string {
  return surface === "floor"
    ? "active:bg-background"
    : "hover:bg-background active:bg-background";
}

/** The shared trigger treatment for Select and for a plain Dropdown trigger. */
export function menuTrigger(surface: MenuSurface): string {
  return [
    "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-3 py-2",
    "border border-border bg-surface",
    "font-body text-body-md text-text-primary",
    "transition-colors duration-150 ease-out motion-reduce:transition-none",
    surface === "floor"
      ? "active:bg-background"
      : "hover:border-primary hover:bg-background active:bg-background",
    "outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
    "disabled:cursor-not-allowed disabled:opacity-50",
    MENU_CONTROL_MIN_HEIGHT[surface],
  ].join(" ");
}

/**
 * A field or group label. §7 fixes the label role at Inter Bold; §13 keeps
 * floor text at 16px and reserves the muted secondary colour for office
 * screens, where it still clears AA but is not operational floor text.
 */
export function menuLabel(surface: MenuSurface): string {
  return surface === "floor"
    ? "font-label text-body-md font-bold text-text-primary"
    : "font-label text-body-sm font-bold text-text-secondary";
}

/**
 * Joins class names, dropping falsy entries.
 *
 * BoardUI's own files import `cx` (https://www.boardui.com/r/cx.json), a
 * `tailwind-merge` wrapper. That helper is owned by BoardUI slice 7
 * (buttons / inputs) and does not exist on `v1` yet, so slice 3 does not fork
 * it: this is a plain join, with no last-write-wins conflict resolution. A
 * `className` an caller passes is therefore appended, and whether it wins over
 * a utility in the recipe depends on CSS source order — it cannot be relied
 * on to override one. When slice 7 lands `cx`, swap this out for it; see the
 * slice 3 report.
 */
export function joinClasses(
  ...values: Array<string | false | null | undefined>
): string {
  return values.filter(Boolean).join(" ");
}
