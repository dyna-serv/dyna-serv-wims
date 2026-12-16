/**
 * BoardUI — React Aria select with a styled trigger and a non-modal menu.
 *
 * Source: https://www.boardui.com/r/select.json (file
 *         `components/base/select/select.tsx`)
 * Fetched: 2026-12-11 with plain `curl`; the BoardUI CLI was not run.
 * Registry version: the BoardUI registry publishes no version field — its
 *         items declare `$schema: https://ui.shadcn.com/schema/registry-item.json`
 *         under registry `boardui` (https://www.boardui.com/r/registry.json).
 *         The copy is pinned instead by the fetched file's SHA-256 prefix
 *         b237a42ce6234abc.
 * Licence: free registry path only (amendment decision C4).
 * Owner:  jaime.t.quidit.jr — BoardUI adoption slice 3.
 *
 * Deviations from the fetched source (the full list, with reasons, is in
 * ./menu-styles.ts):
 *   - `cx` (tailwind-merge) → the plain `joinClasses` in ./menu-styles.ts;
 *     `cx` belongs to BoardUI slice 7 and is not on `v1` yet.
 *   - `surface` prop added, and BoardUI's `size="sm"` dropped. The source's
 *     trigger is `px-2.5 py-2` at 14px text, which measures 38px in a browser
 *     — below both the 44px office and the 56px floor minimum
 *     (ui-ux-design-plan.md §3). The spike could not confirm this height;
 *     it was measured for this slice (see the slice 3 report).
 *   - `ScrollFade` (a progressive blur over the top of a long list) is not
 *     copied: it is a glass effect, which the guide disallows. The list still
 *     scrolls, just without the fade.
 *   - `ChevronDownSmall` from BoardUI's `chevrons` item is replaced by this
 *     app's canonical `ChevronDown` (components/ui/icons), so the slice adds
 *     no second icon source and no SVG with a hardcoded black stroke.
 *   - BoardUI's `Label` (from its `input` item, owned by slice 7) is replaced
 *     by React Aria's own `Label`, styled with this app's label tokens.
 */
"use client";

import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import React from "react";
import type { ReactNode, Ref } from "react";
import {
  Button as AriaButton,
  Label as AriaLabel,
  ListBox as AriaListBox,
  ListBoxItem as AriaListBoxItem,
  Popover as AriaPopover,
  Select as AriaSelect,
  SelectValue as AriaSelectValue,
} from "react-aria-components";
import type {
  ListBoxItemProps as AriaListBoxItemProps,
  SelectProps as AriaSelectProps,
  SelectValueRenderProps as AriaSelectValueRenderProps,
} from "react-aria-components";
import { ChevronDown, Search, X } from "@/components/ui/icons";
import {
  joinClasses,
  MENU_CONTROL_MIN_HEIGHT,
  MENU_FOCUS_RING,
  MENU_ITEM,
  MENU_ITEM_ACTIVE,
  MENU_ITEM_COMPACT,
  MENU_ITEMS_CONTAINER,
  menuItemFeedback,
  menuLabel,
  menuTrigger,
  MENU_POPOVER_COMPACT,
  MENU_POPOVER_SURFACE,
  MENU_POPOVER_WIDTH,
  type MenuSurface,
} from "./menu-styles";
import { useDismissOnOutsidePress, useTriggerToggle } from "./use-dismiss-on-outside-press";

/**
 * Select with a button trigger and a listbox menu that shares the BoardUI
 * menu recipe with Dropdown (surface, shadow, 150ms fade/scale motion, row
 * hover and selected surface) in one of two densities:
 *   compact      (default) as wide as the trigger, or as its longest row
 *   comfortable  the roomier 266px panel
 *
 * `label` renders a visible label above the trigger through React Aria's
 * Label, which names the select for assistive technology. Without it, pass
 * `aria-label` (or `aria-labelledby`). `placeholder` is React Aria's: the
 * trigger shows it until something is selected.
 *
 * Item content is free-form: pass a status dot + text for status selects.
 */

export type SelectVariant = "compact" | "comfortable";

const SelectStyleContext = createContext<{ surface: MenuSurface; variant: SelectVariant }>({
  surface: "office",
  variant: "compact",
});

export interface SelectProps<T extends object = object>
  extends Omit<AriaSelectProps<T>, "children"> {
  /** Visible label above the trigger; React Aria wires it as the accessible name. */
  label?: ReactNode;
  className?: string;
  triggerClassName?: string;
  /** Classes for the open popover (e.g. constrain its width). */
  popoverClassName?: string;
  /** `office` (default, 44px targets) or `floor` (56px targets). */
  surface?: MenuSurface;
  /** The open menu's density: `compact` (default) or the roomier `comfortable`. */
  variant?: SelectVariant;
  children: ReactNode;
  items?: Iterable<T>;
  /** Customise the trigger's rendered value. Falls back to the selected
   *  item's own content when omitted. */
  renderValue?: ReactNode | ((values: AriaSelectValueRenderProps<T>) => ReactNode);
  ref?: Ref<HTMLDivElement>;
}

export function Select<T extends object = object>({
  label,
  className,
  triggerClassName,
  popoverClassName,
  surface = "office",
  variant = "compact",
  children,
  items,
  renderValue,
  ref,
  ...props
}: SelectProps<T>) {
  // The popover is `isNonModal`: react-aria's modal scroll lock puts
  // `overflow: hidden` on <html>, which — with this app's `h-full` root —
  // collapses the page scroll position and visibly yanks the sticky sidebar
  // upward every time a select opens. Non-modal skips the lock, but also
  // disables react-aria's outside-press dismissal (`isDismissable` is
  // hard-coupled to `!isNonModal` in usePopover), so open state is controlled
  // here and dismissal restored manually.
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  useDismissOnOutsidePress(isOpen, () => setIsOpen(false), [triggerRef, popoverRef]);
  // Pressing the trigger while open closes the popover instead of reopening
  const allowOpenChange = useTriggerToggle(isOpen, triggerRef);
  const compact = variant === "compact";
  const searchLabel = `${typeof label === "string" ? label : props["aria-label"] ?? "Options"} search`;

  return (
    <AriaSelect
      ref={ref}
      {...props}
      isOpen={isOpen}
      onOpenChange={(o) => allowOpenChange(o) && setIsOpen(o)}
      className={joinClasses("group flex flex-col", label ? "gap-1.5" : undefined, className)}
    >
      {({ isOpen: open, isRequired }) => (
        <>
          {label ? (
            <AriaLabel className={menuLabel(surface)}>
              {label}
              {/* The asterisk is the marker; red is reserved for failure and
                  destructive actions (§6), so it stays in the label colour. */}
              {isRequired ? <span aria-hidden>{" *"}</span> : null}
            </AriaLabel>
          ) : null}
          <AriaButton
            ref={triggerRef}
            className={joinClasses(menuTrigger(surface), triggerClassName)}
          >
            <AriaSelectValue className="flex min-w-0 items-center gap-1.5 truncate">
              {renderValue as never /* RAC accepts node or render-prop */}
            </AriaSelectValue>
            <ChevronDown
              aria-hidden
              className={joinClasses(
                "size-5 shrink-0 text-text-secondary transition-transform duration-150",
                "motion-reduce:transition-none",
                open && "rotate-180",
              )}
            />
          </AriaButton>
          <AriaPopover
            ref={popoverRef}
            isNonModal
            offset={4}
            className={joinClasses(
              MENU_POPOVER_SURFACE,
              "flex flex-col",
              compact
                ? // As wide as the trigger, or as its longest row.
                  `${MENU_POPOVER_COMPACT} w-max min-w-(--trigger-width)`
                : // Listbox rows already space themselves 4px apart, so the
                  // surface sits a touch tighter than the action-menu Dropdown.
                  `${MENU_POPOVER_WIDTH} p-2`,
              popoverClassName,
            )}
          >
            <SelectStyleContext.Provider value={{ surface, variant }}>
              <SelectList
                items={items}
                searchLabel={searchLabel}
              >
                {children}
              </SelectList>
            </SelectStyleContext.Provider>
          </AriaPopover>
        </>
      )}
    </AriaSelect>
  );
}

/**
 * The listbox. A long list opens with its selected row centred (a year list
 * opens on the chosen year, not on its first). React Aria's own scroll on
 * open does not run for a pointer open here; it still keeps the keyboard's
 * row in view.
 *
 * The max height is stated in rows, not pixels, because a floor row is 56px
 * and an office row 44px: either way the panel shows four and a half rows, so
 * a longer list reads as one that scrolls.
 */
function SelectList<T extends object>({
  items,
  searchLabel,
  children,
}: {
  items?: Iterable<T>;
  searchLabel: string;
  children: ReactNode;
}) {
  const { surface } = useContext(SelectStyleContext);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredItems = items
    ? Array.from(items).filter((item) => {
        if (!normalizedQuery) return true;
        const candidate = item as T & { textValue?: string; label?: string; name?: string; title?: string; id?: string };
        const text = candidate.textValue ?? candidate.label ?? candidate.name ?? candidate.title ?? candidate.id ?? String(item);
        return text.toLocaleLowerCase().includes(normalizedQuery);
      })
    : undefined;
  const filteredChildren = normalizedQuery && !items
    ? React.Children.toArray(children).filter((child) => {
        if (!React.isValidElement<{ children?: ReactNode; textValue?: string }>(child)) return false;
        const text = child.props.textValue ?? textFromNode(child.props.children);
        return text.toLocaleLowerCase().includes(normalizedQuery);
      })
    : children;
  const hasNoMatches = normalizedQuery && (
    filteredItems ? filteredItems.length === 0 : React.Children.count(filteredChildren) === 0
  );
  useLayoutEffect(() => {
    const list = listRef.current;
    const selected = list?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    if (!list || !selected || list.scrollHeight <= list.clientHeight) return;
    // Layout offsets, not client rects: the panel is still scaled while it enters.
    const top = selected.offsetTop - list.offsetTop;
    list.scrollTop = top - (list.clientHeight - selected.offsetHeight) / 2;
  }, []);
  return (
    <div className="relative flex min-h-0 flex-col">
      <div className={`relative shrink-0 border-b border-border px-2 py-2 ${surface === "floor" ? "min-h-14" : "min-h-11"}`}>
        <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-text-secondary" />
        <input
          ref={inputRef}
          type="search"
          aria-label={searchLabel}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              listRef.current?.querySelector<HTMLElement>('[role="option"]')?.focus();
            }
          }}
          placeholder="Search options…"
          className={`w-full rounded-lg border border-outline-variant bg-surface-white pl-9 pr-10 font-body text-body-md text-on-surface placeholder:text-text-secondary focus-visible:outline-2 focus-visible:outline-primary ${surface === "floor" ? "min-h-14 text-base" : "min-h-11"}`}
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear option search"
            onClick={() => { setQuery(""); inputRef.current?.focus(); }}
            className={`absolute right-2 top-1/2 inline-flex -translate-y-1/2 items-center justify-center rounded-full text-text-secondary focus-visible:outline-2 focus-visible:outline-primary ${surface === "floor" ? "size-14" : "size-11"}`}
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        ) : null}
      </div>
      <AriaListBox
        ref={listRef}
        items={filteredItems}
        className={joinClasses(
          MENU_ITEMS_CONTAINER,
          "min-h-0 overflow-y-auto overscroll-contain",
          surface === "floor" ? "max-h-[264px]" : "max-h-[208px]",
        )}
      >
        {filteredChildren}
      </AriaListBox>
      {hasNoMatches ? (
        <p role="status" className="px-3 py-3 font-body text-body-sm text-text-secondary">No matching options.</p>
      ) : null}
    </div>
  );
}

function textFromNode(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textFromNode).join(" ");
  if (React.isValidElement<{ children?: ReactNode }>(node)) return textFromNode(node.props.children);
  return "";
}

export interface SelectItemProps extends Omit<AriaListBoxItemProps, "children"> {
  children?: ReactNode;
}

export function SelectItem({ className, children, ...props }: SelectItemProps) {
  const { surface, variant } = useContext(SelectStyleContext);
  return (
    <AriaListBoxItem
      {...props}
      className={(state) =>
        joinClasses(
          MENU_ITEM,
          MENU_CONTROL_MIN_HEIGHT[surface],
          variant === "compact" && MENU_ITEM_COMPACT,
          menuItemFeedback(surface),
          // React Aria moves DOM focus through options on pointer movement as
          // well as by keyboard, and `:focus-visible` does not match in the
          // pointer case - so the ring comes off its own state, not the CSS
          // pseudo-class. Selection keeps its tint; only focus gets the ring,
          // so a keyboard user can tell the two apart.
          state.isFocusVisible && MENU_FOCUS_RING,
          state.isSelected && MENU_ITEM_ACTIVE,
          state.isDisabled && "cursor-not-allowed opacity-50",
          typeof className === "function" ? className(state) : className,
        )
      }
    >
      {children}
    </AriaListBoxItem>
  );
}
