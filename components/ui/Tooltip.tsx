"use client";

/**
 * Tooltip — our API, BoardUI's appearance.
 *
 * Source: https://www.boardui.com/r/tooltip.json (file
 *         `components/base/tooltip/tooltip.tsx`)
 * Fetched: 2026-12-12 with plain `curl`; the BoardUI CLI was not run.
 * Registry schema: the BoardUI registry publishes no version field — its items
 *         declare `$schema: https://ui.shadcn.com/schema/registry-item.json`
 *         under registry `boardui` (https://www.boardui.com/r/registry.json).
 *         The copy is pinned by the fetch date instead (decision C5).
 * Licence: free registry path only (amendment decision C4).
 * Owner:  jaime.t.quidit.jr — BoardUI adoption slice 9.
 *
 * **Only the appearance is BoardUI's.** The registry item is a
 * `react-aria-components` `TooltipTrigger` + `Tooltip` pair: the copy is a
 * child of `<Tooltip>`, there is no `position` prop (react-aria has
 * `placement`), and the trigger must be a focusable react-aria component.
 * Seventeen files import this module's `content` / `position` shape, and the
 * triggers are plain `<span>`s and `<button>`s. Adopting BoardUI's API would
 * rewrite all of them, which is slice 8's scope — so this slice took the light
 * surface, the caret and the fade-only entry, and kept our contract. Same
 * call slice 7 made for `Input`.
 *
 * What changed from the fetched source, and why:
 *
 *   - §10. The source's `blur-[4px]` on enter and exit is dropped; the guide
 *     retires glass and blur outright. The current treatment uses a short fade
 *     only; scale and positional movement are intentionally absent.
 *   - §12/§13. A `motion-reduce:` stand-down on the transition; this repo has
 *     no global prefers-reduced-motion rule.
 *   - §13. BoardUI's 12px caption step becomes `text-body-sm` (14px), the
 *     office minimum. The tooltip is office-only (below), so the 16px floor
 *     minimum does not apply to it.
 *   - BoardUI's `z-120` becomes `z-(--z-tooltip)`, the tooltip rung of the
 *     slice 9 stacking ladder (`app/globals.css`, "BoardUI slice 9").
 *   - BoardUI's token names (`background-primary-default`,
 *     `border-button-default`, `shadow-dropdown`) are replaced by this app's
 *     tokens, as slice 3 did in `menu-styles.ts`. The previous dark
 *     `bg-slate-900` surface is gone with them: BoardUI's tooltip is a light
 *     card in the same family as the dropdown panel.
 *   - `aria-describedby` is wired onto the trigger element, which our own
 *     version never did. The shared message contract asks that important
 *     information be available to assistive technology, and a `role="tooltip"`
 *     node nothing points at is announced by nothing.
 *
 * **Floor rule (`boardui-component-mapping.md` line 26): a tooltip must never
 * be the only way to show required information on a floor screen.** A
 * warehouseman on a handheld with gloves has no hover and may never open it.
 * Tooltips here are office-only progressive disclosure — something that adds
 * to what is already on screen, never something the user must read to finish
 * the task. The guard is a source scan in
 * `components/ui/__tests__/Tooltip.test.tsx`: nothing under `components/floor/`
 * may reference this component.
 */

import React, { cloneElement, isValidElement, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface TooltipProps {
  content: React.ReactNode;
  position?: "top" | "bottom" | "left" | "right";
  children: React.ReactNode;
  className?: string;
}

/** The caret, per side. Each one points at the trigger from the tooltip's own
 *  edge, the way BoardUI's `TOOLTIP_CARETS` do — drawn per side rather than
 *  rotated, so its footprint and its layout box always agree. */
const caretStyles = {
  top: "-bottom-1 left-1/2 -translate-x-1/2 border-r border-b",
  bottom: "-top-1 left-1/2 -translate-x-1/2 border-l border-t",
  left: "-right-1 top-1/2 -translate-y-1/2 border-t border-r",
  right: "-left-1 top-1/2 -translate-y-1/2 border-b border-l",
};

export function Tooltip({
  content,
  position = "top",
  children,
  className = "",
}: TooltipProps) {
  const [isVisible, setIsVisible] = useState(false);
  const tooltipId = useId();
  const triggerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [tooltipPlacement, setTooltipPlacement] = useState(position);
  const [tooltipPoint, setTooltipPoint] = useState<{ top: number; left: number; transform: string } | null>(null);

  useEffect(() => {
    if (!isVisible) {
      setTooltipPoint(null);
      return;
    }

    const updatePosition = () => {
      const anchor = triggerRef.current?.getBoundingClientRect();
      const tooltip = tooltipRef.current?.getBoundingClientRect();
      if (!anchor || !tooltip) return;

      const gap = 8;
      const edge = 8;
      let nextPlacement = position;
      if (nextPlacement === "top" && anchor.top < tooltip.height + gap + edge) nextPlacement = "bottom";
      if (nextPlacement === "bottom" && anchor.bottom + tooltip.height + gap + edge > window.innerHeight) nextPlacement = "top";
      if (nextPlacement === "left" && anchor.left < tooltip.width + gap + edge) nextPlacement = "right";
      if (nextPlacement === "right" && anchor.right + tooltip.width + gap + edge > window.innerWidth) nextPlacement = "left";

      const centerX = Math.min(
        Math.max(anchor.left + anchor.width / 2, tooltip.width / 2 + edge),
        window.innerWidth - tooltip.width / 2 - edge,
      );
      const centerY = Math.min(
        Math.max(anchor.top + anchor.height / 2, tooltip.height / 2 + edge),
        window.innerHeight - tooltip.height / 2 - edge,
      );

      let left: number;
      let top: number;
      let transform: string;
      if (nextPlacement === "top") {
        left = centerX;
        top = anchor.top - gap;
        transform = "translate(-50%, -100%)";
      } else if (nextPlacement === "bottom") {
        left = centerX;
        top = anchor.bottom + gap;
        transform = "translate(-50%, 0)";
      } else if (nextPlacement === "left") {
        left = anchor.left - gap;
        top = centerY;
        transform = "translate(-100%, -50%)";
      } else {
        left = anchor.right + gap;
        top = centerY;
        transform = "translate(0, -50%)";
      }

      if (nextPlacement === "top" || nextPlacement === "bottom") {
        top = Math.min(Math.max(top, tooltip.height + edge), window.innerHeight - edge);
      } else {
        left = Math.min(Math.max(left, tooltip.width + edge), window.innerWidth - edge);
      }
      setTooltipPlacement(nextPlacement);
      setTooltipPoint({ top, left, transform });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isVisible, position]);

  if (!content) return <>{children}</>;

  // Point the trigger at the copy for assistive technology. Only a single
  // element child can carry the attribute; anything else (a fragment, a string,
  // a list) is rendered untouched, exactly as before.
  const describedChildren =
    isValidElement<{ "aria-describedby"?: string }>(children) && isVisible
      ? cloneElement(children, { "aria-describedby": tooltipId })
      : children;

  return (
    <div
      ref={triggerRef}
      className={`relative inline-flex ${className}`}
      onMouseEnter={() => setIsVisible(true)}
      onMouseLeave={() => setIsVisible(false)}
      onFocus={() => setIsVisible(true)}
      onBlur={() => setIsVisible(false)}
      onPointerDown={(event) => {
        if (event.pointerType === "touch") setIsVisible(true);
      }}
      onTouchStart={() => setIsVisible(true)}
      onKeyDown={(event) => {
        if (event.key === "Escape") setIsVisible(false);
      }}
    >
      {describedChildren}
      {isVisible && typeof document !== "undefined" && createPortal(
        <div
          ref={tooltipRef}
          role="tooltip"
          id={tooltipId}
          style={tooltipPoint ? { position: "fixed", top: tooltipPoint.top, left: tooltipPoint.left, transform: tooltipPoint.transform } : { position: "fixed", top: 0, left: 0, visibility: "hidden" }}
          className="z-(--z-tooltip) max-w-[min(240px,calc(100vw-16px))] select-none rounded-lg border border-border bg-surface px-3 py-2 font-body text-body-sm font-medium text-text-primary shadow-elevation-1 pointer-events-none animate-in fade-in duration-100 motion-reduce:animate-none"
        >
          <span
            aria-hidden="true"
            className={`absolute size-2 rotate-45 border-border bg-surface ${caretStyles[tooltipPlacement]}`}
          />
          <span className="relative">{content}</span>
        </div>,
        document.body,
      )}
    </div>
  );
}
