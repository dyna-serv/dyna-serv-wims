// Shell navigation — one navigation registry, two alternate presentations.
//
// Traceability: specs/05-ui-shell-and-navigation/design.md §4
// (`DesktopSidebar` and `MobileFloorNavigation` are alternate presentations
// of the same navigation registry) and §3.3. requirements.md R3.4, R3.6, R3.7, R4.1/R4.2.
//
// Visual layer: BoardUI adoption slice 2 (boardui-slice-plan.md), 2026-12-11.
// The panel, row and label styling comes from `components/global/BoardUiSidebar.tsx`
// (trimmed from the BoardUI `sidebar` registry item), and the counter and
// shortcut pills from the copied `Counter` and `Kbd` leaf items. Behaviour —
// the registry, role filtering, active-route matching, Ctrl+digit shortcuts,
// the floor tab bar's structure and the sheet's drag gesture — is unchanged.
// The floor bottom tab bar is restyled with the same tokens, never replaced
// (Product Owner decision, revision-log.md 2026-12-11).

"use client";

import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Menu,
  X,
  ChevronRight,
  Search,
  Sparkles,
} from "@/components/ui/icons";
import type { ComponentType, PointerEvent as ReactPointerEvent } from "react";
import {
  ElseIcon,
  BillingIcon,
  DocumentIcon,
  FileOrganizerIcon,
  GlobalIcon,
  ImportIcon,
  OutgoingIcon,
  PackagingIcon,
  ProfileIcon,
  QualityIcon,
  ReportsIcon,
  SettingsIcon,
  TestingIcon,
  VmiIcon,
  type BrandIconProps,
} from "./BrandIcons";
import type { AuthorizationContext } from "@/lib/rbac/session";
import type { SessionPresentationTier } from "@/lib/shell/surface";
import { roleDisplayLabel } from "@/lib/shell/surface";
import {
  filterVisibleRoutes,
  groupRoutesForSidebar,
  selectRoutesForPresentation,
  type NavSection,
} from "@/lib/shell/navigation";
import { resolveActiveRouteId } from "@/lib/shell/active-route";
import { isScanLoopRoute } from "@/lib/shell/scan-loop";
import type { RouteRegistryEntry } from "@/lib/shell/registry";
import { resolveShellUserDisplay } from "@/app/(authenticated)/actions";
import { boardUiSidebar, SidebarCollapsible } from "./BoardUiSidebar";
import controlCenterSidebar from "./ControlCenterSidebar.module.css";
import { Counter } from "@/components/ui/Counter";
import { Kbd } from "@/components/ui/Kbd";
import { Tooltip } from "@/components/ui/Tooltip";
import { cx } from "@/lib/ui/cx";

// Icon map keyed by route id.
const ROUTE_ICON_MAP: Record<string, ComponentType<BrandIconProps>> = {
  root: GlobalIcon,
  receiving: ElseIcon,
  "receiving-detail": ElseIcon,
  inventory: VmiIcon,
  outgoing: OutgoingIcon,
  transfers: TestingIcon,
  inspection: QualityIcon,
  "inspection-detail": QualityIcon,
  "inventory-pick-list-execute": OutgoingIcon,
  "inventory-pick-list-dispatch": OutgoingIcon,
  enrollment: FileOrganizerIcon,
  migration: ImportIcon,
  approvals: QualityIcon,
  documents: DocumentIcon,
  reports: ReportsIcon,
  "billing-pricing": BillingIcon,
  sync: TestingIcon,
  profile: ProfileIcon,
  settings: SettingsIcon,
  portal: GlobalIcon,
  "portal-inventory": VmiIcon,
  "portal-orders": ElseIcon,
  "portal-documents": PackagingIcon,
  "portal-notifications": GlobalIcon,
  "portal-labels": PackagingIcon,
  notifications: GlobalIcon,
};

const SHORT_LABEL_OVERRIDES: Record<string, string> = {
  root: "Dashboard",
  receiving: "Receiving",
  inventory: "Master Inventory",
  outgoing: "Outgoing",
  approvals: "Approvals",
  reports: "Reports & Analytics",
  documents: "Documents",
  enrollment: "Data Management",
  migration: "Data Migration",
  portal: "Organization Portal",
  "billing-pricing": "Billing & Pricing",
};

const WarehouseSearchDialog = dynamic(
  () => import("./WarehouseSearch").then((module) => module.WarehouseSearchDialog),
  { ssr: false },
);

// Floor navigation has very limited horizontal space. Keep these labels
// intentionally short while the expanded navigation retains the full labels.
const MOBILE_LABEL_OVERRIDES: Record<string, string> = {
  root: "Dashboard",
  receiving: "Receiving",
  inventory: "Inventory",
  outgoing: "Outgoing",
};

function routeIcon(id: string): ComponentType<BrandIconProps> {
  return ROUTE_ICON_MAP[id] ?? GlobalIcon;
}

function toLabel(id: string): string {
  if (SHORT_LABEL_OVERRIDES[id]) return SHORT_LABEL_OVERRIDES[id];
  return id
    .split("-")
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");
}

function initials(name: string | null): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function groupTestId(group: string): string {
  return group.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function isNavigableEntry(entry: RouteRegistryEntry): boolean {
  return !entry.path.includes("[");
}

function shortcutLabel(index: number): string {
  if (index < 9) return `Ctrl+${index + 1}`;
  if (index === 9) return "Ctrl+0";
  return `Ctrl+Shift+${index - 9}`;
}

/**
 * Detail and creation routes intentionally do not appear as separate sidebar
 * destinations. Keep their owning work area highlighted instead of leaving
 * the user without an active navigation cue.
 */
function resolveNavigationActiveId(currentPath: string, activeId: string | null): string | null {
  const path = currentPath.split("?")[0].split("#")[0].replace(/\/$/, "");
  if (path === "" || path === "/" || path === "/dashboard") return "root";
  if (path === "/receiving" || path.startsWith("/receiving/")) return "receiving";
  if (
    path === "/inventory" ||
    path.startsWith("/inventory/") ||
    path === "/transfers" ||
    path.startsWith("/transfers/") ||
    path === "/inspection" ||
    path.startsWith("/inspection/")
  ) {
    return "inventory";
  }
  if (
    path === "/outgoing" ||
    path.startsWith("/outgoing/") ||
    path.startsWith("/pick-lists/")
  ) {
    return "outgoing";
  }
  if (path === "/approvals" || path.startsWith("/approvals/")) return "approvals";
  if (path === "/reports" || path.startsWith("/reports/")) return "reports";
  if (path === "/documents" || path.startsWith("/documents/")) return "documents";
  if (
    path === "/enrollment" ||
    path.startsWith("/enrollment/") ||
    path.startsWith("/master-data/")
  ) {
    return "enrollment";
  }
  if (path === "/migration" || path.startsWith("/migration/")) return "migration";
  if (path === "/billing-pricing" || path.startsWith("/billing-pricing/")) return "billing-pricing";
  if (path === "/settings" || path.startsWith("/settings/")) return "settings";
  if (path === "/profile" || path.startsWith("/profile/")) return "profile";
  if (path === "/portal" || path.startsWith("/portal/")) {
    if (path === "/portal/inventory" || path.startsWith("/portal/inventory/")) return "portal-inventory";
    if (path === "/portal/orders" || path.startsWith("/portal/orders/")) return "portal-orders";
    if (path === "/portal/documents" || path.startsWith("/portal/documents/")) return "portal-documents";
    if (path === "/portal/notifications" || path.startsWith("/portal/notifications/")) return "portal-notifications";
    if (path === "/portal/labels" || path.startsWith("/portal/labels/")) return "portal-labels";
    return "portal";
  }
  return activeId;
}

function MiniNavLink({
  entry,
  isActive,
  onNavigate,
  pendingApprovalCount = 0,
  shortcutNumber,
  controlCenter = false,
}: {
  entry: RouteRegistryEntry;
  isActive: boolean;
  onNavigate?: () => void;
  pendingApprovalCount?: number;
  shortcutNumber?: number;
  controlCenter?: boolean;
}) {
  const Icon = routeIcon(entry.id);
  const label = toLabel(entry.id);
  const [isHovered, setIsHovered] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const [mounted, setMounted] = useState(false);
  const linkRef = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePosition = () => {
    if (linkRef.current) {
      const rect = linkRef.current.getBoundingClientRect();
      const navRect = linkRef.current.closest("nav")?.getBoundingClientRect();
      setCoords({
        top: rect.top + rect.height / 2,
        left: (navRect?.right ?? 88) + 8,
      });
    }
  };

  const handleMouseEnter = () => {
    updatePosition();
    setIsHovered(true);
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
  };

  useEffect(() => {
    if (!isHovered) return;
    const handleScrollOrResize = () => setIsHovered(false);
    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    return () => {
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, [isHovered]);

  return (
    <>
      <Link
        ref={linkRef}
        href={entry.path}
        data-testid={`nav-entry-${entry.id}`}
        aria-current={isActive ? "page" : undefined}
        aria-label={`${label}${shortcutNumber ? ` (${shortcutLabel(shortcutNumber - 1)})` : ""}`}
        onClick={() => {
          setIsHovered(false);
          onNavigate?.();
        }}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onFocus={handleMouseEnter}
        onBlur={handleMouseLeave}
        data-active={isActive ? "true" : "false"}
        className={cx(
          boardUiSidebar.railRow,
          controlCenter && controlCenterSidebar.row,
          controlCenter && isActive && controlCenterSidebar.rowCollapsedActive,
          !controlCenter && (isActive
            ? "bg-primary/8 text-primary shadow-nav-selected"
            : "text-text-secondary hover:bg-primary/5 hover:text-primary"),
        )}
      >
        <Icon
          size={22}
          strokeWidth={2.5}
          aria-hidden="true"
          className={controlCenter ? controlCenterSidebar.officeIcon : isActive ? boardUiSidebar.icon.selected : boardUiSidebar.icon.idle}
        />
        {entry.id === "approvals" && pendingApprovalCount > 0 && (
          <Counter
            data-testid="approval-count-badge"
            className={controlCenter
              ? "absolute right-0 top-0 z-10 h-5 min-w-5 rounded-full border-2 border-surface-white bg-error text-surface-white"
              : "absolute -right-1 -top-1 h-4 min-w-4 rounded-full border border-border bg-error text-surface-white"}
          >
            {pendingApprovalCount > 9 ? "9+" : pendingApprovalCount}
          </Counter>
        )}
      </Link>

      {mounted && isHovered && coords && typeof document !== "undefined" && createPortal(
        <div
          role="tooltip"
          style={{
            position: "fixed",
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            transform: "translateY(-50%)",
            zIndex: 60,
          }}
          className="pointer-events-none flex items-center gap-2 rounded-2lg border border-border bg-surface px-3 py-1.5 shadow-sidebar whitespace-nowrap tooltip-fade-in"
        >
          {/* Arrow */}
          <span
            className="absolute -left-1 top-1/2 -translate-y-1/2 h-2 w-2 rotate-45 border-b border-l border-border bg-surface"
            aria-hidden="true"
          />
          <span className="font-label text-label font-semibold text-text-primary">
            {label}
          </span>
          {isActive && (
            <Counter color="primary" className="rounded-full px-1.5">
              Active
            </Counter>
          )}
          {shortcutNumber && <Kbd>{shortcutLabel(shortcutNumber - 1)}</Kbd>}
        </div>,
        document.body
      )}
    </>
  );
}

function NavLink({
  entry,
  isActive,
  tier,
  variant = "tab",
  onNavigate,
  compact = false,
  isMini = false,
  pendingApprovalCount = 0,
  shortcutNumber,
  controlCenter = false,
}: {
  entry: RouteRegistryEntry;
  isActive: boolean;
  tier: SessionPresentationTier;
  variant?: "tab" | "list";
  onNavigate?: () => void;
  compact?: boolean;
  isMini?: boolean;
  pendingApprovalCount?: number;
  shortcutNumber?: number;
  controlCenter?: boolean;
}) {
  const Icon = routeIcon(entry.id);
  const label = toLabel(entry.id);
  const floorText = tier === "floor";
  const floorIconSize = entry.id === "receiving" ? 36 : 30;

  if (tier === "floor" && variant === "tab") {
    const tabLabel = MOBILE_LABEL_OVERRIDES[entry.id] ?? label;
    return (
      <Link
        href={entry.path}
        data-testid={`nav-entry-${entry.id}`}
        aria-current={isActive ? "page" : undefined}
        aria-label={tabLabel}
        onClick={onNavigate}
        title={label}
        className={`group relative flex min-h-14 min-w-0 flex-1 items-center justify-center rounded-lg px-1 py-1
          font-label tracking-normal text-text-secondary transition-colors duration-200 ease-out
          active:opacity-75 focus:outline-hidden motion-reduce:transition-none`}
      >
        <span
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl transition-[background-color,color,box-shadow] duration-200 ease-out motion-reduce:transition-none group-focus-visible:ring-2 group-focus-visible:ring-primary group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-surface ${isActive ? "bg-primary/10 text-brand-navy" : "bg-transparent text-text-secondary group-hover:bg-primary/5 group-hover:text-brand-navy"}`}
        >
          <Icon size={floorIconSize} strokeWidth={2.25} className="shrink-0" aria-hidden="true" />
        </span>
      </Link>
    );
  }

  if (isMini) {
    return (
      <MiniNavLink
        entry={entry}
        isActive={isActive}
        onNavigate={onNavigate}
        pendingApprovalCount={pendingApprovalCount}
        shortcutNumber={shortcutNumber}
        controlCenter={controlCenter}
      />
    );
  }

  return (
    <Link
      href={entry.path}
      data-testid={`nav-entry-${entry.id}`}
      aria-current={isActive ? "page" : undefined}
      onClick={onNavigate}
      data-active={isActive ? "true" : "false"}
      className={cx(
        boardUiSidebar.row.base,
        // Floor rows are reached through the navigation sheet: 56px targets
        // and 16px type (ui-ux-design-plan.md §3). Office rows keep the
        // approved 44px target.
        floorText ? "min-h-14 gap-3 py-2" : compact ? "min-h-11 gap-2.5" : "min-h-12 gap-3",
        floorText ? "text-mono-md" : "text-label",
        isActive ? controlCenter ? controlCenterSidebar.rowActive : boardUiSidebar.row.selected : controlCenter ? controlCenterSidebar.row : boardUiSidebar.row.idle,
      )}
    >
      <span
        className={cx(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-2lg transition-colors duration-200 ease-out motion-reduce:transition-none",
          controlCenter ? controlCenterSidebar.officeIcon : isActive ? boardUiSidebar.icon.selected : boardUiSidebar.icon.idle,
        )}
      >
        <Icon size={18} strokeWidth={2.5} aria-hidden="true" />
      </span>
      <span
        className={cx(
          "min-w-0 flex-1 wrap-break-word leading-tight",
          floorText ? "text-mono-md" : "text-label",
          isActive ? controlCenter ? "font-bold text-heading" : "font-bold text-text-primary" : controlCenter ? "font-semibold text-white" : "font-semibold text-text-primary",
        )}
      >
        {label}
      </span>
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {shortcutNumber && !compact && !floorText && (
          <Kbd
            className={cx(
              "pointer-events-none transition-opacity duration-200 motion-reduce:transition-none",
              isActive
                ? "bg-primary/10 text-primary opacity-100"
                : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
            )}
          >
            {shortcutLabel(shortcutNumber - 1)}
          </Kbd>
        )}
        {entry.id === "approvals" && pendingApprovalCount > 0 && (
          <Counter
            data-testid="approval-count-badge"
            className={cx(
              "h-5 min-w-5 rounded-full px-1.5 bg-error text-surface-white",
              // The sheet is floor-reachable: keep the count at 16px there.
              floorText ? "text-mono-md" : "text-label",
            )}
          >
            {pendingApprovalCount > 99 ? "99+" : pendingApprovalCount}
          </Counter>
        )}
        <ChevronRight
          size={isActive ? 18 : 16}
          strokeWidth={2.5}
          aria-hidden="true"
          className={cx(
            "shrink-0",
            isActive && "text-primary",
            isActive && controlCenter && "text-heading",
            isActive && controlCenter && controlCenterSidebar.activeChevron,
            controlCenter && !isActive && "text-white/55",
            // Floor rows are touched, never hovered: the chevron is always
            // visible there (ui-ux-design-plan.md §12).
            !isActive &&
              (floorText
                ? "text-text-secondary"
                : "text-text-secondary opacity-0 transition-opacity duration-200 group-hover:opacity-100 motion-reduce:transition-none"),
          )}
        />
      </div>
    </Link>
  );
}

function GroupedSections({
  sections,
  activeId,
  tier,
  onNavigate,
  compact = false,
  isMini = false,
  pendingApprovalCount = 0,
  shortcutNumberById,
  controlCenter = false,
}: {
  sections: readonly NavSection[];
  activeId: string | null;
  tier: SessionPresentationTier;
  onNavigate?: () => void;
  compact?: boolean;
  isMini?: boolean;
  pendingApprovalCount?: number;
  shortcutNumberById?: ReadonlyMap<string, number>;
  controlCenter?: boolean;
}) {
  const floorText = tier === "floor";

  if (isMini) {
    return (
      <div className="flex flex-col gap-2 py-1">
        {sections.map((section, sIdx) => (
          <div key={section.group} className="flex flex-col items-center gap-1.5">
            {sIdx > 0 && <div className="my-1.5 h-px w-6 bg-border" aria-hidden="true" />}
            {section.entries.map((entry) => (
              <NavLink
                key={entry.id}
                entry={entry}
                isActive={entry.id === activeId}
                tier={tier}
                variant="list"
                isMini={true}
                onNavigate={onNavigate}
                pendingApprovalCount={pendingApprovalCount}
                shortcutNumber={shortcutNumberById?.get(entry.id)}
                controlCenter={controlCenter}
              />
            ))}
          </div>
        ))}
      </div>
    );
  }

  return (
    <>
      {sections.map((section) => (
        <div key={section.group} className={compact ? "mb-0" : "mb-4"}>
          <div
            data-testid={`nav-group-${groupTestId(section.group)}`}
            className={cx(
              boardUiSidebar.groupLabel,
              compact ? "px-2.5 pb-0.5 pt-0.5" : "px-3 pb-2 pt-3",
              floorText ? "text-mono-md" : "text-mono-sm",
              controlCenter && controlCenterSidebar.groupLabel,
            )}
          >
            <span>{section.group}</span>
            <span aria-hidden="true" className={cx("h-px flex-1 bg-border", controlCenter && controlCenterSidebar.groupRule)} />
          </div>
          <div className={`flex flex-col ${compact ? "gap-0.5" : "gap-1"}`}>
            {section.entries.map((entry) => (
              <NavLink
                key={entry.id}
                entry={entry}
                isActive={entry.id === activeId}
                tier={tier}
                variant="list"
                onNavigate={onNavigate}
                compact={compact}
                pendingApprovalCount={pendingApprovalCount}
                shortcutNumber={shortcutNumberById?.get(entry.id)}
                controlCenter={controlCenter}
              />
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

export function ShellNavigation({
  tier,
  context,
  currentPath,
  mobileNavOpen = false,
  onCloseMobileNav,
  onOpenAssistant,
  desktopOpen = false,
  pendingApprovalCount = 0,
}: {
  tier: SessionPresentationTier;
  context: Pick<AuthorizationContext, "grants">;
  currentPath: string;
  mobileNavOpen?: boolean;
  onCloseMobileNav?: () => void;
  onOpenAssistant?: () => void;
  // Desktop (lg+) sidebar collapsed/expanded state — distinct from
  // mobileNavOpen, which only ever applies below lg. Defaults collapsed.
  desktopOpen?: boolean;
  pendingApprovalCount?: number;
}) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [activeRoleKeys, setActiveRoleKeys] = useState<readonly string[]>([]);
  const [isMoreOpen, setMoreOpen] = useState(false);
  const [isWarehouseSearchOpen, setWarehouseSearchOpen] = useState(false);
  const [isTabBarHidden, setTabBarHidden] = useState(false);
  const tabBarRef = useRef<HTMLElement>(null);
  const keyboardNavigationRef = useRef(false);

  useEffect(() => {
    setTabBarHidden(false);
    if (tier !== "floor") return;

    let previousY = Math.max(0, window.scrollY);
    let accumulated = 0;
    function handleScroll() {
      const y = Math.max(0, window.scrollY);
      const delta = y - previousY;
      previousY = y;
      if (y <= 16 || isMoreOpen || (keyboardNavigationRef.current && tabBarRef.current?.contains(document.activeElement))) {
        accumulated = 0;
        setTabBarHidden(false);
        return;
      }
      accumulated = Math.sign(delta) === Math.sign(accumulated) ? accumulated + delta : delta;
      if (Math.abs(accumulated) >= 10) {
        setTabBarHidden(accumulated > 0);
        accumulated = 0;
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Tab") {
        keyboardNavigationRef.current = true;
        setTabBarHidden(false);
      }
    }
    function handlePointerDown() {
      keyboardNavigationRef.current = false;
    }
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("pointerdown", handlePointerDown, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [tier, currentPath, isMoreOpen]);

  useEffect(() => {
    let active = true;
    resolveShellUserDisplay()
      .then((result) => {
        if (active) {
          setDisplayName(result.displayName);
          setActiveRoleKeys(result.activeRoleKeys);
        }
      })
      .catch(() => {
        if (active) setDisplayName(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setMoreOpen(false);
    setWarehouseSearchOpen(false);
  }, [currentPath]);

  useEffect(() => {
    onCloseMobileNav?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPath]);

  const visible = filterVisibleRoutes(context).filter(
    (entry) => entry.launchStatus !== "planned",
  );
  const presented = selectRoutesForPresentation(visible, tier).filter(isNavigableEntry);
  const activeId = resolveNavigationActiveId(currentPath, resolveActiveRouteId(currentPath));
  const sections = groupRoutesForSidebar(presented);
  const roleLabel = roleDisplayLabel(activeRoleKeys);
  const shortcutEntries = presented;
  const shortcutNumberById = new Map(
    shortcutEntries.map((entry, index) => [entry.id, index + 1] as const),
  );

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName.toLowerCase();
      if (
        target?.isContentEditable ||
        tagName === "input" ||
        tagName === "textarea" ||
        tagName === "select"
      ) {
        return;
      }
      if (!event.ctrlKey || event.metaKey) return;
      const number = Number(event.key);
      if (!Number.isInteger(number) || number < 0 || number > 9) return;
      const index = event.shiftKey ? number + 9 : number === 0 ? 9 : number - 1;
      const entry = shortcutEntries[index];
      if (!entry) return;
      event.preventDefault();
      router.push(entry.path);
      onCloseMobileNav?.();
    }

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [onCloseMobileNav, router, shortcutEntries]);

  useEffect(() => {
    if (tier !== "office") return;
    function handleWarehouseSearchShortcut(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName.toLowerCase();
      if (target?.isContentEditable || tagName === "input" || tagName === "textarea" || tagName === "select") return;
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      setWarehouseSearchOpen(true);
    }
    window.addEventListener("keydown", handleWarehouseSearchShortcut);
    return () => window.removeEventListener("keydown", handleWarehouseSearchShortcut);
  }, [tier]);

  const primaryFloorEntries = presented.slice(0, 4);

  if (tier === "floor" && isScanLoopRoute(currentPath)) {
    return null;
  }

  if (tier === "floor") {
    return (
      <>
        <nav
          data-testid="floor-tab-bar"
          ref={tabBarRef}
          aria-label="Primary navigation"
          aria-hidden={isTabBarHidden || undefined}
          inert={isTabBarHidden}
          className={cx(
            boardUiSidebar.floorPanel,
            "fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-40 rounded-full transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none sm:inset-x-6",
            isTabBarHidden
              ? "translate-y-[calc(100%+env(safe-area-inset-bottom)+1rem)] opacity-0 pointer-events-none"
              : "translate-y-0 opacity-100",
          )}
        >
          {primaryFloorEntries.map((entry) => (
            <NavLink key={entry.id} entry={entry} isActive={entry.id === activeId} tier={tier} />
          ))}
          {presented.length > primaryFloorEntries.length && (
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-expanded={isMoreOpen}
              aria-label="More navigation options"
              className="group flex min-h-14 min-w-0 flex-1 items-center justify-center rounded-lg px-1 py-1 font-label tracking-normal text-text-secondary transition-[transform,color,background-color] duration-200 ease-out hover:bg-primary/5 hover:text-primary active:scale-[0.94] active:opacity-75 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none"
            >
              <Menu size={28} strokeWidth={2.25} className="shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105 group-active:scale-90 motion-reduce:transition-none" aria-hidden="true" />
            </button>
          )}
        </nav>
        {isMoreOpen && (
          <MoreOverlay
            sections={sections}
            activeId={activeId}
            displayName={displayName}
            roleLabel={roleLabel}
            tier={tier}
            pendingApprovalCount={pendingApprovalCount}
            onSearch={() => setWarehouseSearchOpen(true)}
            onOpenAssistant={() => { onOpenAssistant?.(); setMoreOpen(false); }}
            onClose={() => setMoreOpen(false)}
          />
        )}
      </>
    );
  }

  return (
    <>
      <nav
        data-testid="desktop-sidebar"
        aria-label="Primary navigation"
        aria-hidden={false}
        className={cx(
          boardUiSidebar.panel,
          controlCenterSidebar.panel,
          "print-hide hidden transition-[width] duration-300 ease-in-out motion-reduce:transition-none lg:fixed lg:bottom-0 lg:left-0 lg:top-0 lg:z-40 lg:flex",
          desktopOpen ? "lg:w-[264px]" : "lg:w-[88px]",
        )}
      >
        <span aria-hidden="true" data-testid="desktop-sidebar-top-corner" className={controlCenterSidebar.topCornerFill} />
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50
                     focus:rounded focus:bg-surface focus:px-4 focus:py-2 focus:text-primary
                     focus:font-label focus:text-body-md focus:shadow-lg"
        >
          Skip to content
        </a>

        <div
          data-testid="desktop-brand-panel"
          className={cx(
            "hidden h-[76px] shrink-0 items-center lg:flex",
            controlCenterSidebar.brandPanel,
            desktopOpen ? "justify-start px-5" : "justify-center px-0",
          )}
        >
          <Link
            href="/"
            aria-label="Dyna-Serv WIMS home"
            className={cx(
              "flex h-full min-w-0 items-center focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary",
              desktopOpen ? "gap-3" : "w-full justify-center",
            )}
          >
            <span className={controlCenterSidebar.logoBadge}>
              <Image
                src="/logo-hd.png"
                alt=""
                width={40}
                height={40}
                priority
                className="brand-logo-image h-10 w-10 shrink-0 object-contain"
              />
            </span>
            <SidebarCollapsible collapsed={!desktopOpen} className="shrink-0">
              <span className="whitespace-nowrap font-heading text-[18px] leading-6 font-bold tracking-tight text-white">
                Dyna-Serv WIMS
              </span>
            </SidebarCollapsible>
          </Link>
        </div>

        {/* Navigation Section List */}
        <div
          data-testid="desktop-sidebar-scroll"
          role="region"
          aria-label="Sidebar navigation links"
          tabIndex={0}
          className={`py-3 transition-[padding] duration-300 ease-in-out motion-reduce:transition-none ${desktopOpen ? "px-3" : "px-0"} ${controlCenterSidebar.navScroll}`}
        >
          <div key={desktopOpen ? "expanded" : "collapsed"} className={controlCenterSidebar.navContent}>
            {tier === "office" && (
              <button
                type="button"
                aria-label="Search warehouse, shortcut Control K or Command K"
                aria-keyshortcuts="Control+K Meta+K"
                onClick={() => setWarehouseSearchOpen(true)}
                title={!desktopOpen ? "Search warehouse (Ctrl+K / ⌘K)" : undefined}
                className={cx(
                  "mb-3 flex min-h-11 w-full items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 text-left font-body text-[14px] leading-5 text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
                  !desktopOpen && "justify-center px-0",
                )}
              >
                <Search size={18} className="shrink-0" aria-hidden="true" />
                <SidebarCollapsible collapsed={!desktopOpen} className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center justify-between gap-2">
                    <span className="truncate">Search warehouse</span>
                    <kbd className="shrink-0 rounded border border-white/20 bg-white/10 px-1.5 py-0.5 font-mono text-[11px] leading-4 text-white/80">Ctrl / ⌘ K</kbd>
                  </span>
                </SidebarCollapsible>
              </button>
            )}
            <GroupedSections
              sections={sections}
              activeId={activeId}
              tier={tier}
              compact
              isMini={!desktopOpen}
              pendingApprovalCount={pendingApprovalCount}
              shortcutNumberById={shortcutNumberById}
              controlCenter
            />
          </div>
        </div>

        {/* User Footer Card */}
        <div className={cx("border-t border-border bg-background transition-[padding] duration-300 ease-in-out motion-reduce:transition-none", controlCenterSidebar.userFooter, desktopOpen ? "p-3" : "p-2 text-center")}>
          <div className={cx("flex items-center transition-[gap,padding] duration-300 ease-in-out motion-reduce:transition-none", controlCenterSidebar.userCard, desktopOpen ? "gap-3 rounded-2lg border border-border bg-surface p-3 shadow-sidebar" : "justify-center p-1")}>
            <span
              className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/10 font-heading text-label font-bold text-white"
              title={`${displayName ?? "admin"} (${roleLabel})`}
            >
              {initials(displayName)}
              <span aria-hidden="true" className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-surface bg-success" />
            </span>
            <SidebarCollapsible collapsed={!desktopOpen} className="min-w-0 flex-1">
              <span className="block min-w-0 whitespace-nowrap">
                <span className={cx("block truncate font-heading text-label font-bold text-text-primary", controlCenterSidebar.userName)}>{displayName ?? "admin"}</span>
                <span className={cx("block truncate font-body text-body-xs text-text-secondary", controlCenterSidebar.userRole)}>{roleLabel}</span>
              </span>
            </SidebarCollapsible>
          </div>
        </div>
      </nav>

      {mobileNavOpen && (
        <div className="lg:hidden">
          <MoreOverlay
            sections={sections}
            activeId={activeId}
            displayName={displayName}
            roleLabel={roleLabel}
            tier={tier}
            pendingApprovalCount={pendingApprovalCount}
            onSearch={() => setWarehouseSearchOpen(true)}
            onOpenAssistant={() => onOpenAssistant?.()}
            onClose={() => onCloseMobileNav?.()}
          />
        </div>
      )}
      {tier === "office" && (
        <WarehouseSearchDialog isOpen={isWarehouseSearchOpen} onClose={() => setWarehouseSearchOpen(false)} />
      )}
    </>
  );
}

const MENU_SNAP_HEIGHTS = [55, 85, 95] as const;

function MoreOverlay({
  sections,
  activeId,
  displayName,
  roleLabel,
  tier,
  pendingApprovalCount,
  onSearch,
  onOpenAssistant,
  onClose,
}: {
  sections: readonly NavSection[];
  activeId: string | null;
  displayName: string | null;
  roleLabel: string;
  tier: SessionPresentationTier;
  pendingApprovalCount: number;
  onSearch: () => void;
  onOpenAssistant: () => void;
  onClose: () => void;
}) {
  const floorText = tier === "floor";
  const [snapHeight, setSnapHeight] = useState<number>(85);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
    viewportHeight: number;
  } | null>(null);

  function startDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || dragRef.current) return;
    const startHeight = sheetRef.current?.getBoundingClientRect().height ?? 0;
    // Measure the viewport independently: a new gesture can interrupt a snap
    // animation while the rendered sheet is still between resting heights.
    const viewportHeight = overlayRef.current?.getBoundingClientRect().height || window.innerHeight;
    const height = startHeight || viewportHeight * snapHeight / 100;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, startY: event.clientY, startHeight: height, viewportHeight };
    setDragHeight(height);
  }

  function heightAtPointer(clientY: number) {
    const drag = dragRef.current!;
    return Math.max(0, Math.min(drag.viewportHeight * 0.95, drag.startHeight + drag.startY - clientY));
  }

  function finishDrag(event: ReactPointerEvent<HTMLDivElement>, cancelled = false) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const heightPercent = heightAtPointer(event.clientY) / drag.viewportHeight * 100;
    // Clear before releasing capture: the resulting lostpointercapture event
    // must not cancel an already-completed gesture.
    dragRef.current = null;
    setDragHeight(null);
    if (event.type !== "lostpointercapture") event.currentTarget.releasePointerCapture(event.pointerId);
    if (cancelled) return;
    if (heightPercent < 35) {
      onClose();
      return;
    }
    setSnapHeight(MENU_SNAP_HEIGHTS.reduce<number>((nearest, height) =>
      Math.abs(height - heightPercent) < Math.abs(nearest - heightPercent) ? height : nearest,
    55));
  }

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex h-dvh flex-col justify-end animate-in fade-in duration-200 motion-reduce:animate-none"
      role="dialog"
      aria-modal="true"
      aria-label="Navigation menu"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        className="fixed inset-0 bg-brand-navy/60 transition-opacity duration-300 motion-reduce:transition-none"
        onClick={onClose}
      />

      {/* Bottom sheet: only the handle owns resize gestures. */}
      <div
        ref={sheetRef}
        style={{ height: dragHeight === null ? `${snapHeight}dvh` : `${dragHeight}px` }}
        className={cx(
          boardUiSidebar.sheetPanel,
          "relative z-10 rounded-t-[1.75rem]",
          dragHeight === null
            ? "transition-[height] duration-200 ease-out motion-reduce:transition-none"
            : "transition-none",
        )}
      >
        {/* Grab Handle */}
        <div
          role="slider"
          tabIndex={0}
          aria-label="Resize navigation menu"
          aria-orientation="vertical"
          aria-valuemin={55}
          aria-valuemax={95}
          aria-valuenow={snapHeight}
          aria-valuetext={`${snapHeight}% of screen height`}
          title="Drag up to expand, down to shrink or close. Use arrow keys to resize."
          className="flex min-h-14 w-full shrink-0 touch-none select-none items-center justify-center cursor-grab active:cursor-grabbing focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
          onPointerDown={startDrag}
          onPointerMove={(event) => {
            if (dragRef.current?.pointerId === event.pointerId) setDragHeight(heightAtPointer(event.clientY));
          }}
          onPointerUp={(event) => finishDrag(event)}
          onPointerCancel={(event) => finishDrag(event, true)}
          onLostPointerCapture={(event) => finishDrag(event, true)}
          onKeyDown={(event) => {
            if (dragRef.current) return;
            const nextHeight = event.key === "Home" ? 55
              : event.key === "End" ? 95
                : event.key === "ArrowUp" ? MENU_SNAP_HEIGHTS.find((height) => height > snapHeight) ?? 95
                  : event.key === "ArrowDown" ? [...MENU_SNAP_HEIGHTS].reverse().find((height) => height < snapHeight) ?? 55
                    : null;
            if (nextHeight === null) return;
            event.preventDefault();
            setSnapHeight(nextHeight);
          }}
        >
          <div className="h-1.5 w-12 rounded-full bg-border" aria-hidden="true" />
        </div>

        {/* Header with User Profile & Close Button */}
        <div className="flex items-center justify-between border-b border-border bg-background px-5 py-3.5 shrink-0">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2lg border border-border bg-primary/10 font-label text-label font-bold text-primary">
              {initials(displayName)}
            </span>
            <div className="min-w-0">
              <p className="truncate font-heading text-body-md font-bold text-text-primary">
                {displayName ?? "Navigation Menu"}
              </p>
              <p className={`truncate font-body text-text-secondary ${floorText ? "text-body-md" : "text-body-sm"}`}>
                {roleLabel}
              </p>
            </div>
          </div>
          <Tooltip content="Close navigation menu">
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={onClose}
              className={`flex ${floorText ? "h-14 w-14" : "h-11 w-11"} items-center justify-center rounded-full text-text-secondary transition-[background-color,color,transform] duration-200 hover:bg-primary/5 hover:text-primary focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary active:scale-95 motion-reduce:transition-none`}
            >
              <X size={20} aria-hidden="true" />
            </button>
          </Tooltip>
        </div>

        {/* Scrollable Navigation List */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 pb-[calc(2.5rem+env(safe-area-inset-bottom))] space-y-2">
          {tier === "office" && (
            <button
              type="button"
              aria-label="Search warehouse, shortcut Control K or Command K"
              aria-keyshortcuts="Control+K Meta+K"
              onClick={() => { onSearch(); onClose(); }}
              className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-border bg-surface px-3 text-left font-body text-[14px] text-text-secondary transition-colors hover:bg-surface-light-grey hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Search size={18} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">Search warehouse</span>
              <kbd className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] leading-4">Ctrl / ⌘ K</kbd>
            </button>
          )}
          <button
            type="button"
            onClick={() => { onOpenAssistant(); onClose(); }}
            className={`flex ${floorText ? "min-h-14" : "min-h-11"} w-full items-center gap-2 rounded-lg border border-border bg-surface px-3 text-left font-body text-body-md font-semibold text-text-primary transition-colors hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary`}
          >
            <Sparkles size={18} className="shrink-0 text-primary" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">WIMS Assistant</span>
          </button>
          <GroupedSections
            sections={sections}
            activeId={activeId}
            tier={tier}
            onNavigate={onClose}
            pendingApprovalCount={pendingApprovalCount}
          />
        </div>
      </div>
    </div>
  );
}
