"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Responsive, useContainerWidth, type Layout, type ResponsiveLayouts } from "react-grid-layout";
import { WIDGET_REGISTRY, type DashboardWidget } from "@/lib/dashboard/config";
import styles from "./CustomizableDashboard.module.css";

const BREAKPOINTS = { lg: 1120, md: 768, sm: 0 } as const;
const COLUMNS = { lg: 12, md: 6, sm: 1 } as const;

type Props = {
  widgets: DashboardWidget[];
  children: ReactNode;
  onLayoutChange: (layout: Layout) => void;
  onReady: () => void;
};

export function stackLayout(widgets: DashboardWidget[], columns: number, draggable: boolean): Layout {
  let y = 0;
  return widgets.map((widget) => {
    const item = {
      i: widget.instanceId,
      x: 0,
      y,
      w: columns,
      h: widget.layout.h,
      minW: columns,
      maxW: columns,
      minH: 1,
      maxH: 24,
      isDraggable: draggable,
      isResizable: false,
    };
    y += item.h;
    return item;
  });
}

export function tabletLayout(widgets: DashboardWidget[]): Layout {
  let y = 0;
  let nextColumn = 0;
  let currentRowHeight = 0;
  const layout: Array<Layout[number]> = [];

  for (const widget of widgets) {
    const fullWidth = widget.layout.w >= 8;
    if (fullWidth && nextColumn !== 0) {
      y += currentRowHeight;
      nextColumn = 0;
      currentRowHeight = 0;
    }

    const w = fullWidth ? COLUMNS.md : COLUMNS.md / 2;
    const h = widget.layout.h;
    layout.push({
      i: widget.instanceId,
      x: fullWidth ? 0 : nextColumn * w,
      y,
      w,
      h,
      minW: w,
      maxW: w,
      minH: 1,
      maxH: 24,
      isDraggable: false,
      isResizable: false,
    });

    if (fullWidth) {
      y += h;
    } else {
      currentRowHeight = Math.max(currentRowHeight, h);
      nextColumn += 1;
      if (nextColumn === 2) {
        y += currentRowHeight;
        nextColumn = 0;
        currentRowHeight = 0;
      }
    }
  }

  return layout;
}

export function DashboardGridEditor({ widgets, children, onLayoutChange, onReady }: Props) {
  const { width, containerRef, mounted } = useContainerWidth({ initialWidth: 1120 });
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const updateDensity = () => setCompact(root.dataset.density === "compact");
    updateDensity();
    const observer = new MutationObserver(updateDensity);
    observer.observe(root, { attributes: true, attributeFilter: ["data-density"] });
    return () => observer.disconnect();
  }, []);
  // RGL cannot resolve a breakpoint at a zero-width container (common during
  // first paint and in layout-less test environments). Preserve the mobile
  // breakpoint until a real measurement is available.
  const measuredWidth = Math.max(width, 320);
  const layouts = useMemo<ResponsiveLayouts>(() => ({
    lg: widgets.map((widget) => ({
      i: widget.instanceId,
      ...widget.layout,
      minW: WIDGET_REGISTRY[widget.widgetKey].minSize.w,
      maxW: WIDGET_REGISTRY[widget.widgetKey].maxSize.w,
      minH: widget.widgetKey === "stock-health"
        ? Math.max(7, WIDGET_REGISTRY[widget.widgetKey].minSize.h)
        : WIDGET_REGISTRY[widget.widgetKey].minSize.h,
      maxH: WIDGET_REGISTRY[widget.widgetKey].maxSize.h,
    })),
    // Keep a two-column tablet grid. Only desktop geometry is persisted, so
    // pointer drag/resize stays disabled until the contract supports saving
    // breakpoint-specific layouts.
    md: tabletLayout(widgets),
    sm: stackLayout(widgets, COLUMNS.sm, false),
  }), [widgets]);

  useEffect(() => {
    if (mounted) onReady();
  }, [mounted, onReady]);

  return (
    <div ref={containerRef} className="min-w-0">
      {mounted ? (
        <Responsive
          className={styles.editor}
          width={measuredWidth}
          layouts={layouts}
          breakpoints={BREAKPOINTS}
          cols={COLUMNS}
          rowHeight={56}
          margin={compact ? [12, 12] : [20, 20]}
          containerPadding={[0, 0]}
          dragConfig={{ enabled: true, handle: ".dashboard-widget-drag-handle", cancel: "input,textarea,select,[data-grid-cancel]", enableUserSelectHack: false }}
          resizeConfig={{ enabled: true, handles: ["se"], enableUserSelectHack: false }}
          onLayoutChange={(_layout, nextLayouts) => {
            if (nextLayouts.lg) onLayoutChange(nextLayouts.lg);
          }}
        >
          {children}
        </Responsive>
      ) : (
        <div className="grid min-w-0 grid-cols-1 gap-5" aria-hidden="true">
          {widgets.map((widget) => <div key={widget.instanceId} className="min-h-48 animate-pulse rounded-xl bg-surface-light-grey" />)}
        </div>
      )}
    </div>
  );
}
