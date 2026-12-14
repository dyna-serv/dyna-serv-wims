"use client";

import { useEffect, useMemo, type ReactNode } from "react";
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

function stackLayout(widgets: DashboardWidget[], columns: number, draggable: boolean): Layout {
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

export function DashboardGridEditor({ widgets, children, onLayoutChange, onReady }: Props) {
  const { width, containerRef, mounted } = useContainerWidth({ initialWidth: 1120 });
  const layouts = useMemo<ResponsiveLayouts>(() => ({
    lg: widgets.map((widget) => ({
      i: widget.instanceId,
      ...widget.layout,
      minW: WIDGET_REGISTRY[widget.widgetKey].minSize.w,
      maxW: WIDGET_REGISTRY[widget.widgetKey].maxSize.w,
      minH: WIDGET_REGISTRY[widget.widgetKey].minSize.h,
      maxH: WIDGET_REGISTRY[widget.widgetKey].maxSize.h,
    })),
    md: stackLayout(widgets, COLUMNS.md, true),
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
          width={width}
          layouts={layouts}
          breakpoints={BREAKPOINTS}
          cols={COLUMNS}
          rowHeight={56}
          margin={[20, 20]}
          containerPadding={[0, 0]}
          dragConfig={{ enabled: true, handle: ".dashboard-widget-drag-handle", cancel: "button,input,textarea,select,[data-grid-cancel]", enableUserSelectHack: false }}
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
