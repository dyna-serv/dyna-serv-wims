/**
 * Button — BoardUI adoption slice 7.
 *
 *   Source:   https://www.boardui.com/r/button.json
 *   File:     components/base/buttons/button.tsx
 *   Fetched:  2026-12-11 (plain curl; the BoardUI CLI was not run)
 *   Registry: https://www.boardui.com/r/registry.json carries no `version`
 *             field; the item declares `$schema`
 *             https://ui.shadcn.com/schema/registry-item.json. Free tier —
 *             the item has no `pro` flag. Licence text still unrecorded (C4).
 *   Owner:    jaime.t.quidit.jr
 *
 * What was kept from the registry item: the style-map shape built with
 * `sortCx`, the `cx` merge (so a caller's className always wins), and
 * `leadingIcon` / `trailingIcon` taking a Remix Icon *component reference*
 * rather than a rendered element, with `directionalIconClass` mirroring
 * navigation glyphs in RTL. BoardUI's icon-only square sizing was **not**
 * copied: nothing in this app renders an icon-only button today, and a 24–36px
 * square would fail §8.3 anyway. Slice 8 can add it at the floor sizes if a
 * caller needs one.
 *
 * What was overridden, and why:
 *
 *  - Sizes. BoardUI ships medium 36px, small 32px, xs 24px. Every one of those
 *    is under the touch targets in ui-ux-design-plan.md §8.3 (office 44px,
 *    floor 56px, floor primary 64px), so the whole scale moves up:
 *      sm 44px (office minimum) · md 48px · lg 56px · floor 64px.
 *    `sm` was 32px here before this slice, which was already an office-rule
 *    violation; it is 44px now.
 *  - Text. BoardUI's `text-body-medium` is 14px. Floor variants use
 *    `text-body-lg` (18px) and md/lg use `text-body-md` (16px) so no floor
 *    surface renders text under 16px.
 *  - Colours. BoardUI's own tokens (`bg-button-primary`, `text-text-white`,
 *    `border-border-button-default`) are replaced by this app's `@theme`
 *    tokens. No raw hex.
 *  - Our existing public API is kept whole: `variant`, `size`, `isLoading`,
 *    `loadingText`, `leftIcon`, `rightIcon`, `fullWidth`. Migrating callers to
 *    BoardUI's own prop names is slice 8's job, not this one's.
 *
 * Note for the slices that consume this (3 dropdown/select, 4 table/pagination,
 * 5 settings): `size="floor"` here is 64px, because a button on a floor screen
 * is the screen's primary action (§8.3 "floor primary action 64px"). The same
 * word on `Input` is 56px, the floor tier for a control you type into. Pairing
 * a floor Button with a floor Input on one row therefore leaves an 8px delta —
 * that is the rule, not a mistake. For a secondary floor action that must line
 * up with a floor Input, pass `surface="floor" size="lg"`.
 */
import React, { forwardRef } from "react";
import { cx, sortCx } from "@/lib/ui/cx";
import { directionalIconClass } from "@/lib/ui/directional-icon";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "outline"
  | "destructive"
  | "ghost"
  | "link"
  | "floor-primary"
  | "floor-success"
  | "floor-danger";

export type ButtonSize = "sm" | "md" | "lg" | "floor";

/**
 * A Remix Icon component reference (`RiAddLine`, not `<RiAddLine />`), the
 * shape BoardUI's own registry items pass around.
 */
export type ButtonIconComponent = React.ComponentType<{
  className?: string;
  "aria-hidden"?: boolean | "true" | "false";
}>;

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  loadingText?: string;
  /** Rendered element placed before the label. */
  leftIcon?: React.ReactNode;
  /** Rendered element placed after the label. */
  rightIcon?: React.ReactNode;
  /** BoardUI-style icon component reference, sized by this component. */
  leadingIcon?: ButtonIconComponent;
  /** BoardUI-style icon component reference, sized by this component. */
  trailingIcon?: ButtonIconComponent;
  /**
   * Which rule set the control is sized against. `"floor"` clamps the button
   * to the floor tier whatever `size` says, so a floor screen cannot end up
   * with a 44px target or 14px text. The `floor-*` variants imply it.
   */
  surface?: "office" | "floor";
  fullWidth?: boolean;
}

const styles = sortCx({
  base: [
    "inline-flex items-center justify-center whitespace-nowrap select-none",
    "font-heading font-semibold",
    "transition-[color,background-color,border-color,box-shadow,transform] duration-150 motion-reduce:transition-none",
    "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2",
    "disabled:opacity-50 disabled:pointer-events-none disabled:cursor-not-allowed",
  ].join(" "),

  /**
   * Heights are the floor rules, not BoardUI's: office controls never go below
   * 44px and the floor tier is a full 64px primary CTA.
   */
  size: {
    sm: "h-11 px-4 gap-2 rounded-control text-body-sm",
    md: "h-12 px-5 gap-2 rounded-control text-body-md",
    lg: "h-14 px-6 gap-2.5 rounded-control text-body-md",
    floor: "h-16 min-h-[64px] px-6 gap-3 rounded-control text-body-lg",
  },

  /** Icon sizes track the control height rather than BoardUI's 20/18/14px. */
  icon: {
    sm: "size-4 shrink-0",
    md: "size-5 shrink-0",
    lg: "size-5 shrink-0",
    floor: "size-6 shrink-0",
  },

  variant: {
    primary: "bg-primary text-white hover:bg-primary-hover active:scale-[0.98] focus-visible:ring-primary shadow-elevation-1",
    secondary:
      "bg-surface text-text-primary border border-border hover:bg-action-hover hover:border-action-hover-border active:scale-[0.98] focus-visible:ring-primary shadow-elevation-1",
    outline:
      "border border-border text-text-primary hover:bg-action-hover hover:border-action-hover-border active:scale-[0.98] focus-visible:ring-primary",
    destructive: "bg-error text-white hover:bg-error/90 active:scale-[0.98] focus-visible:ring-error shadow-elevation-1",
    ghost: "text-text-primary hover:bg-action-hover hover:border-action-hover-border active:scale-[0.98] focus-visible:ring-primary",
    link: "text-primary underline-offset-4 hover:text-action-hover-text hover:underline p-0 h-auto focus-visible:ring-primary",
    // §13 asks for the same Vibrant Blue focus ring on every interactive
    // element; `ring-offset-2` puts the ring on the page surface, so it reads
    // against the filled button rather than disappearing into it.
    "floor-primary":
      "bg-primary text-white font-bold tracking-wide uppercase active:scale-[0.97] focus-visible:ring-primary",
    "floor-success":
      "bg-success text-white font-bold tracking-wide uppercase active:scale-[0.97] focus-visible:ring-primary",
    "floor-danger":
      "bg-error text-white font-bold tracking-wide uppercase active:scale-[0.97] focus-visible:ring-primary",
  },
});

/**
 * A floor screen never renders a control under the floor rules, whatever the
 * caller passed for `size` (§8.3). Without this, `variant="floor-primary"
 * size="sm"` would put a 44px button with 14px text on a scan screen.
 *
 *   floor-* variant  → the floor primary CTA: always 64px.
 *   surface="floor"  → a secondary floor action: at least 56px, text >= 16px.
 */
function resolveSize(
  size: ButtonSize,
  isFloorVariant: boolean,
  isFloorSurface: boolean,
): ButtonSize {
  if (isFloorVariant) return "floor";
  if (isFloorSurface) return size === "sm" || size === "md" ? "lg" : size;
  return size;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "primary",
    size = "md",
    isLoading = false,
    loadingText,
    leftIcon,
    rightIcon,
    leadingIcon: Leading,
    trailingIcon: Trailing,
    surface = "office",
    fullWidth = false,
    className,
    disabled,
    children,
    type = "button",
    ...props
  },
  ref,
) {
  const isFloorVariant = variant.startsWith("floor-");
  const effectiveSize = resolveSize(size, isFloorVariant, surface === "floor");
  const iconClass = styles.icon[effectiveSize];

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || isLoading}
      aria-busy={isLoading ? "true" : undefined}
      className={cx(
        styles.base,
        // `link` carries its own height and padding; it is not a sized control.
        variant !== "link" && styles.size[effectiveSize],
        styles.variant[variant],
        fullWidth && "w-full",
        className,
      )}
      {...props}
    >
      {isLoading ? (
        <>
          <span aria-hidden="true" className="h-4 w-8 shrink-0 animate-pulse rounded bg-current/25" />
          <span>{loadingText || children}</span>
        </>
      ) : (
        <>
          {leftIcon && <span className="inline-flex shrink-0 items-center">{leftIcon}</span>}
          {Leading && <Leading className={cx(iconClass, directionalIconClass(Leading))} aria-hidden />}
          {children}
          {Trailing && <Trailing className={cx(iconClass, directionalIconClass(Trailing))} aria-hidden />}
          {rightIcon && <span className="inline-flex shrink-0 items-center">{rightIcon}</span>}
        </>
      )}
    </button>
  );
});

Button.displayName = "Button";

/** Style maps, exported for the slices that compose on top of this button. */
export const buttonStyles = styles;
