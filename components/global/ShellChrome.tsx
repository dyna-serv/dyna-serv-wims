// Renders full shell composition: AppHeader, ShellNavigation, StatusRegion, and page content slot.
// Traceability: design.md §4, requirements.md R5.1, R5.5

"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, ChevronDown, ChevronLeft, Keyboard, PanelLeftClose, PanelLeftOpen, Settings, Wifi, WifiOff } from "@/components/ui/icons";
import { resolveSessionPresentationTier } from "@/lib/shell/surface";
import { isScanLoopRoute } from "@/lib/shell/scan-loop";
import { useShellSidebar, useDesktopSidebar } from "@/lib/shell/state";
import { useConnectivityStatus } from "@/lib/shell/use-connectivity";
import { useOfflineStatus } from "@/lib/offline/provider";
import { useShellAuthorizationContext } from "./AuthenticatedShellBoundary";
import { ShellNavigation } from "./ShellNavigation";
import { filterVisibleRoutes, selectRoutesForPresentation } from "@/lib/shell/navigation";
import {
  resolveShellNotifications,
  resolveShellPendingApprovalCount,
  resolveShellUserDisplay,
  signOutAction,
} from "@/app/(authenticated)/actions";
import { IdleSessionTracker } from "./IdleSessionTracker";
import type { ShellNotification } from "@/app/(authenticated)/actions";
import {
  markNotificationReadAction,
  markAllNotificationsReadAction,
} from "@/lib/actions/notifications";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import { resolveHelpRoute } from "@/lib/help/resolver";
import { filterVisibleHelpGuides } from "@/lib/help/visibility";
import { PageGuideControl } from "@/components/help/PageGuideControl";
import { AssistantLauncher } from "@/components/ai/AssistantLauncher";
import { ThemeToggle } from "./ThemeToggle";
import { RolePreviewPanel } from "./RolePreviewPanel";

const CONNECTIVITY_LABEL: Record<
  ReturnType<typeof useConnectivityStatus>,
  string
> = {
  online: "Online",
  offline: "Offline",
  checking: "Checking connection…",
};

// Beyond 24h the notification falls back to an absolute date, which must read
// in the facility's configured zone like every other date in the app.
function formatTimeAgo(isoString: string, formatAbsolute: (value: string) => string): string {
  const diffMs = Date.now() - new Date(isoString).getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return formatAbsolute(isoString);
}

function initials(name: string | null): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function ShellChrome({ children }: { children: ReactNode }) {
  const context = useShellAuthorizationContext();
  const { formatDateMedium } = useFormatSettings();
  const pathname = usePathname();
  const router = useRouter();
  const { isOpen, toggle, close } = useShellSidebar();
  const { isOpen: isDesktopOpen, toggle: toggleDesktop } = useDesktopSidebar();
  const connectivityStatus = useConnectivityStatus();
  const offlineStatus = useOfflineStatus();
  const effectiveConnectivity = offlineStatus.connectivity === "checking"
    ? connectivityStatus
    : offlineStatus.connectivity;
  const statusLabel = offlineStatus.sync === "syncing"
    ? "Syncing queued scans…"
    : effectiveConnectivity === "offline"
      ? "Offline"
      : CONNECTIVITY_LABEL[connectivityStatus];
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [organizationScope, setOrganizationScope] = useState<string | null>(null);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isRolePreviewOpen, setIsRolePreviewOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const accountMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);
  const [notifications, setNotifications] = useState<ShellNotification[]>([]);
  const [isNotificationPanelOpen, setIsNotificationPanelOpen] = useState(false);
  const [isShortcutPanelOpen, setIsShortcutPanelOpen] = useState(false);
  const [assistantOpenRequest, setAssistantOpenRequest] = useState(0);
  const notificationPanelRef = useRef<HTMLDivElement | null>(null);
  const desktopBellRef = useRef<HTMLButtonElement | null>(null);
  const mobileBellRef = useRef<HTMLButtonElement | null>(null);

  // ── Mobile Touch Swipe-Right Gesture Navigation ────────────────────────────
  useEffect(() => {
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchStartTime = Date.now();
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.changedTouches.length !== 1) return;
      const touchEndX = e.changedTouches[0].clientX;
      const touchEndY = e.changedTouches[0].clientY;
      const deltaX = touchEndX - touchStartX;
      const deltaY = touchEndY - touchStartY;
      const elapsedTime = Date.now() - touchStartTime;

      // Left-to-right edge swipe (starts in leftmost 80px, horizontal movement > 75px, low vertical drift, < 600ms)
      if (
        touchStartX < 80 &&
        deltaX > 75 &&
        Math.abs(deltaY) < 60 &&
        elapsedTime < 600
      ) {
        if (pathname !== "/" && typeof window !== "undefined" && window.history.length > 1) {
          router.back();
        }
      }
    };

    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchend", handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchend", handleTouchEnd);
    };
  }, [pathname, router]);

  useEffect(() => {
    if (!isAccountMenuOpen) return;
    function handleClickOutside(event: MouseEvent) {
      if (
        accountMenuRef.current &&
        !accountMenuRef.current.contains(event.target as Node)
      ) {
        setIsAccountMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsAccountMenuOpen(false);
        accountMenuTriggerRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isAccountMenuOpen]);

  useEffect(() => {
    let active = true;
    resolveShellUserDisplay()
      .then((result) => {
        if (active) {
          setDisplayName(result.displayName);
          setEmail(result.email);
          setOrganizationScope(result.organizationScope);
        }
      })
      .catch(() => {
        if (active) {
          setDisplayName(null);
          setEmail(null);
          setOrganizationScope(null);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const refreshApprovals = useCallback(() => {
    resolveShellPendingApprovalCount()
      .then((count) => {
        setPendingApprovalCount(count);
      })
      .catch(() => {});
  }, []);

  const refreshNotifications = useCallback(() => {
    resolveShellNotifications()
      .then((result) => {
        setUnreadCount(result.unreadCount);
        setNotifications(result.notifications);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshApprovals();
    refreshNotifications();

    // Periodic polling to keep alerts & unread badges synchronized
    const interval = setInterval(() => {
      refreshApprovals();
      refreshNotifications();
    }, 30000);

    return () => clearInterval(interval);
  }, [pathname, refreshApprovals, refreshNotifications]);

  useEffect(() => {
    if (!isNotificationPanelOpen) return;

    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (
        notificationPanelRef.current &&
        !notificationPanelRef.current.contains(target) &&
        !desktopBellRef.current?.contains(target) &&
        !mobileBellRef.current?.contains(target)
      ) {
        setIsNotificationPanelOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsNotificationPanelOpen(false);
        desktopBellRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isNotificationPanelOpen]);

  function handleNotificationClick(notification: ShellNotification) {
    if (notification.readAt) return;

    setNotifications((current) =>
      current.map((item) =>
        item.id === notification.id
          ? { ...item, readAt: new Date().toISOString() }
          : item,
      ),
    );
    setUnreadCount((count) => Math.max(0, count - 1));
    void markNotificationReadAction(notification.id);
  }

  function handleMarkAllRead() {
    setNotifications((current) =>
      current.map((item) => ({ ...item, readAt: new Date().toISOString() })),
    );
    setUnreadCount(0);
    void markAllNotificationsReadAction();
  }

  const isStandaloneDocRoute =
    pathname?.endsWith("/print") ||
    pathname?.endsWith("/receipt");

  const [isIframe, setIsIframe] = useState(false);

  useEffect(() => {
    try {
      if (window.self !== window.top) {
        setIsIframe(true);
      }
    } catch {
      setIsIframe(true);
    }
  }, []);

  if (isIframe || isStandaloneDocRoute) {
    return (
      <main id="main-content" className="min-h-screen bg-slate-100 p-2 sm:p-4 print:p-0 print:bg-white">
        {children}
      </main>
    );
  }

  const tier = resolveSessionPresentationTier(context?.activeRoleKeys ?? [], context ?? undefined);
  const showFloorTabBar = tier === "floor" && !isScanLoopRoute(pathname);
  const pageTitle = getPageTitle(pathname);
  const helpResolution = pathname ? resolveHelpRoute(pathname) : null;
  const visibleGuideIds = context
    ? new Set(filterVisibleHelpGuides(context).map((guide) => guide.id))
    : new Set<string>();
  const resolvedGuide = helpResolution?.route.disposition === "shell" ? helpResolution.guide : undefined;
  const pageGuide = resolvedGuide && visibleGuideIds.has(resolvedGuide.id) ? resolvedGuide : undefined;
  const canManageAccess = context?.grants.some(
    (grant) => grant.resource === "users" && grant.action === "read",
  );
  const shortcutEntries = context
    ? selectRoutesForPresentation(
        filterVisibleRoutes(context).filter(
          (entry) => entry.launchStatus !== "planned" && !entry.path.includes("["),
        ),
        tier,
      )
    : [];

  function shortcutLabel(index: number): string {
    if (index < 9) return `Ctrl+${index + 1}`;
    if (index === 9) return "Ctrl+0";
    return `Ctrl+Shift+${index - 9}`;
  }

  function navigationLabel(id: string): string {
    const labels: Record<string, string> = {
      root: "Dashboard",
      inventory: "Master Inventory",
      portal: "Organization Portal",
      "billing-pricing": "Billing & Pricing",
      migration: "Data Migration",
    };
    return labels[id] ?? id.split("-").map((part) => part[0].toUpperCase() + part.slice(1)).join(" ");
  }

  return (
    <>
      <header
        inert={isRolePreviewOpen}
        className={`print-hide fixed inset-x-0 top-0 z-50 isolate flex h-14 items-center gap-4 overflow-visible border-b border-border bg-surface px-4 transition-[left] duration-300 ease-in-out motion-reduce:transition-none lg:h-[76px] lg:px-0 lg:gap-0 ${isDesktopOpen ? "lg:left-[264px]" : "lg:left-[88px]"}`}
      >
        {tier !== "floor" && (
          <button
            type="button"
            aria-label="Open navigation"
            aria-expanded={isOpen}
            onClick={toggle}
            className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/5 text-primary transition-colors hover:bg-primary/10 active:scale-[0.97] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary lg:hidden"
          >
            <PanelLeftOpen size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        )}

        <div className="flex flex-1 items-center gap-2.5 lg:hidden">
          {tier === "floor" && pathname !== "/" && (
            <button
              type="button"
              aria-label="Go back to previous page"
              data-testid="mobile-back-button"
              onClick={() => router.back()}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-text-primary hover:bg-slate-200 active:scale-95 transition-all"
            >
              <ChevronLeft size={22} />
            </button>
          )}
          <span className="brand-logo-badge flex h-8 w-8 shrink-0 items-center justify-center rounded-full">
            <img src="/logo-hd.png" alt="Dyna-Serv WIMS" className="brand-logo-image h-8 w-8 object-contain" />
          </span>
          <span className={`min-w-0 flex-1 wrap-break-word font-body font-semibold leading-[1.1] tracking-normal text-text-primary ${tier === "floor" ? "text-[10px]" : "text-sm"}`}>
            {pathname !== "/" ? pageTitle : "Dyna-Serv WIMS"}
          </span>
          <span
            data-testid="connectivity-indicator-mobile"
            role="status"
            aria-label={statusLabel}
            className="ml-auto flex shrink-0 items-center"
          >
            {effectiveConnectivity === "offline" ? (
              <WifiOff size={18} aria-hidden="true" className="text-warning" />
            ) : (
              <Wifi
                size={18}
                aria-hidden="true"
                className={
                  effectiveConnectivity === "online" && offlineStatus.sync !== "syncing"
                    ? "text-status-available"
                    : "text-status-neutral"
                }
              />
            )}
          </span>
          {pageGuide && <PageGuideControl guide={pageGuide} floor={tier === "floor"} />}
          <ThemeToggle floor={tier === "floor"} />
          <button
            ref={mobileBellRef}
            type="button"
            data-testid="notification-bell"
            aria-label="Notifications"
            aria-haspopup="dialog"
            aria-expanded={isNotificationPanelOpen}
            onClick={() => setIsNotificationPanelOpen((open) => !open)}
            className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border/80 bg-surface text-text-secondary shadow-xs transition-[color,background-color,border-color,box-shadow,transform] duration-200 hover:border-primary/40 hover:bg-primary/8 hover:text-primary hover:shadow-elevation-1 active:scale-[0.97] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-offset-0 focus-visible:ring-primary"
          >
            <Bell size={18} aria-hidden="true" />
            {unreadCount > 0 && (
              <span
                data-testid="notification-badge"
                className="absolute right-0 top-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 font-label text-mono-md font-semibold leading-none text-surface"
              >
                {unreadCount}
              </span>
            )}
          </button>
        </div>

        {/* Desktop Header Main Content (Page title, alerts, shortcuts, user profile) */}
        <div className="hidden min-w-0 flex-1 items-center gap-4 px-6 lg:flex">
          {tier !== "floor" && (
            <button
              type="button"
              aria-label={isDesktopOpen ? "Collapse navigation" : "Expand navigation"}
              aria-expanded={isDesktopOpen}
              onClick={toggleDesktop}
              title={isDesktopOpen ? "Collapse sidebar" : "Expand sidebar"}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/15 bg-primary/4 text-text-secondary shadow-xs transition-all hover:border-primary/30 hover:bg-primary/10 hover:text-primary focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
            >
              {isDesktopOpen ? (
                <PanelLeftClose size={18} strokeWidth={2.2} aria-hidden="true" />
              ) : (
                <PanelLeftOpen size={20} strokeWidth={2.2} aria-hidden="true" />
              )}
            </button>
          )}

          <div className="min-w-0 shrink-0">
            <p
              className="truncate font-heading text-[20px] font-bold leading-tight tracking-[-0.015em] text-text-primary"
              title={pageTitle}
            >
              {pageTitle}
            </p>
          </div>
          <div className="mx-auto min-w-0 flex-1" aria-hidden="true" />
          <div className="ml-auto flex min-w-0 items-center gap-3.5">
            <span
              data-testid="connectivity-indicator"
              className="flex shrink-0 items-center gap-1.5 rounded-full border border-status-available/20 bg-status-available/6 px-3 py-1.5 text-body-md font-bold text-text-primary shadow-xs"
            >
              {effectiveConnectivity === "offline" ? (
                <WifiOff size={18} aria-hidden="true" className="text-warning" />
              ) : (
                <Wifi
                  size={18}
                  aria-hidden="true"
                  className={
                    effectiveConnectivity === "online" && offlineStatus.sync !== "syncing"
                      ? "text-status-available"
                      : "text-status-neutral"
                  }
                />
              )}
              {statusLabel}
            </span>
            <button
              ref={desktopBellRef}
              type="button"
              data-testid="notification-bell"
              aria-label="Notifications"
              aria-haspopup="dialog"
              aria-expanded={isNotificationPanelOpen}
              onClick={() => setIsNotificationPanelOpen((open) => !open)}
              className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border/80 bg-surface text-text-secondary shadow-xs transition-[color,background-color,border-color,box-shadow,transform] duration-200 hover:border-primary/40 hover:bg-primary/8 hover:text-primary hover:shadow-elevation-1 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-offset-0 focus-visible:ring-primary"
            >
              <Bell size={18} aria-hidden="true" />
              {unreadCount > 0 && (
                <span
                  data-testid="notification-badge"
                  className="absolute -right-0.5 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-status-held px-1.5 font-label text-mono-md font-bold leading-none text-surface shadow-xs"
                >
                  {unreadCount}
                </span>
              )}
            </button>
            <ThemeToggle />
            {pageGuide && <PageGuideControl guide={pageGuide} floor={tier === "floor"} />}
            {canManageAccess && (
              <Link
                href="/settings"
                aria-label="Settings"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-secondary transition-colors hover:bg-primary/6 hover:text-primary focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Settings size={18} aria-hidden="true" />
              </Link>
            )}
            <div className="relative shrink-0">
              <button
                type="button"
                aria-label="Keyboard shortcuts"
                aria-expanded={isShortcutPanelOpen}
                onClick={() => setIsShortcutPanelOpen((open) => !open)}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-text-secondary transition-colors hover:bg-primary/6 hover:text-primary focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Keyboard size={18} aria-hidden="true" />
              </button>
              {isShortcutPanelOpen && (
                <div className="absolute right-0 top-[calc(100%+8px)] z-40 w-[280px] rounded-xl border border-border bg-surface p-2 shadow-elevation-2">
                  <p className="px-3 py-2 font-heading text-body-md font-bold text-text-primary">Keyboard shortcuts</p>
                  <div className="max-h-[60vh] overflow-y-auto">
                    {shortcutEntries.map((entry, index) => (
                      <Link
                        key={entry.id}
                        href={entry.path}
                        onClick={() => setIsShortcutPanelOpen(false)}
                        className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 font-body text-body-sm text-text-primary hover:bg-background focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <span className="truncate">{navigationLabel(entry.id)}</span>
                        <kbd className="shrink-0 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] font-semibold text-text-secondary">
                          {shortcutLabel(index)}
                        </kbd>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div ref={accountMenuRef} className="relative shrink-0">
              <button
                ref={accountMenuTriggerRef}
                type="button"
                id="account-menu-trigger"
                data-testid="account-menu-trigger"
                aria-label="Account"
                aria-haspopup="dialog"
                aria-expanded={isAccountMenuOpen}
                onClick={() => setIsAccountMenuOpen((open) => !open)}
                className="flex h-11 items-center gap-2 rounded-xl px-1.5 font-label text-body-md text-text-primary transition-colors hover:bg-primary/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-surface">
                  {initials(displayName)}
                </span>
                <span className="max-w-[120px] truncate text-left text-body-md font-bold">{displayName ?? "admin"}</span>
                <ChevronDown size={18} strokeWidth={2.5} aria-hidden="true" />
              </button>
              {isAccountMenuOpen && (
                <div
                  data-testid="account-popup"
                  aria-labelledby="account-menu-trigger"
                  className="absolute right-0 top-[calc(100%+8px)] z-40 min-w-[220px] rounded-xl border border-border bg-surface p-2 shadow-elevation-2"
                >
                  {(email || organizationScope) && (
                    <div role="presentation" className="mb-1 border-b border-border pb-1">
                      {email && (
                        <span
                          className="block truncate px-3 py-1 text-body-sm text-text-secondary"
                          title={email}
                        >
                          {email}
                        </span>
                      )}
                      {organizationScope && (
                        <span
                          data-testid="account-organization-scope"
                          className="block truncate px-3 py-1 text-body-sm text-text-secondary"
                          title={organizationScope}
                        >
                          {organizationScope}
                        </span>
                      )}
                    </div>
                  )}
                  <Link
                    href="/profile"
                    aria-label="Profile"
                    className="block rounded-xl px-3 py-2 font-label text-body-sm font-semibold text-text-primary hover:bg-background focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
                    onClick={() => setIsAccountMenuOpen(false)}
                  >
                    Profile
                  </Link>
                  {context?.activeRoleKeys.includes("supervisor") && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsAccountMenuOpen(false);
                        setIsNotificationPanelOpen(false);
                        setIsShortcutPanelOpen(false);
                        setIsRolePreviewOpen(true);
                      }}
                      className="mt-1 block min-h-11 w-full rounded-xl px-3 py-2 text-left font-label text-body-sm font-semibold text-text-primary hover:bg-background focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      View as Role
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setIsAccountMenuOpen(false);
                      void signOutAction();
                    }}
                    className="mt-1 flex w-full items-center justify-start rounded-xl px-3 py-2 font-label text-body-sm font-semibold text-text-secondary hover:bg-background focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {isNotificationPanelOpen && (
        <div
          ref={notificationPanelRef}
          data-testid="notification-panel"
          aria-labelledby="notification-bell"
          className="fixed inset-x-4 top-14 z-40 max-h-[75vh] w-auto overflow-hidden rounded-2xl border border-border bg-surface shadow-elevation-3 lg:inset-x-auto lg:right-8 lg:top-[86px] lg:w-[360px]"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border px-4 py-3 bg-surface">
            <div className="flex items-center gap-2">
              <span className="font-heading text-body-md font-bold text-text-primary">
                Notifications
              </span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-bold text-primary">
                  {unreadCount} unread
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="font-label text-xs font-semibold text-primary hover:underline"
              >
                Mark all as read
              </button>
            )}
          </div>

          {/* List */}
          <div className="max-h-[60vh] overflow-y-auto divide-y divide-border/60">
            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Bell size={24} className="mx-auto mb-2 text-text-secondary/40" />
                <p className="font-body text-body-sm font-medium text-text-secondary">
                  No notifications yet
                </p>
                <p className="mt-0.5 text-xs text-text-secondary/70">
                  Operational alerts and requests will appear here.
                </p>
              </div>
            ) : (
              notifications.map((notification) => {
                const isUnread = !notification.readAt;
                const content = (
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                        isUnread ? "bg-primary" : "bg-transparent"
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        {notification.category && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-600">
                            {notification.category}
                          </span>
                        )}
                        <span className="font-mono text-[11px] text-text-secondary shrink-0">
                          {formatTimeAgo(notification.createdAt, formatDateMedium)}
                        </span>
                      </div>
                      <p
                        className={`mt-1 font-body text-xs font-semibold leading-snug ${
                          isUnread ? "text-text-primary" : "text-text-secondary"
                        }`}
                      >
                        {notification.title}
                      </p>
                      {notification.body && (
                        <p className="mt-0.5 font-body text-[11px] text-text-secondary/80 line-clamp-2">
                          {notification.body}
                        </p>
                      )}
                    </div>
                  </div>
                );

                return (
                  <div
                    key={notification.id}
                    className={`transition-colors hover:bg-background ${
                      isUnread ? "bg-primary/5" : "bg-surface"
                    }`}
                  >
                    {notification.href ? (
                      <Link
                        href={notification.href}
                        onClick={() => {
                          handleNotificationClick(notification);
                          setIsNotificationPanelOpen(false);
                        }}
                        className="block px-4 py-3 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        {content}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        data-testid="notification-list-item"
                        onClick={() => handleNotificationClick(notification)}
                        className="block w-full px-4 py-3 text-left focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        {content}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {!isRolePreviewOpen && (
        <ShellNavigation
          tier={tier}
          context={{ grants: context?.grants ?? [] }}
          pendingApprovalCount={pendingApprovalCount}
          currentPath={pathname}
          mobileNavOpen={isOpen}
          onCloseMobileNav={close}
          onOpenAssistant={() => {
            setAssistantOpenRequest((request) => request + 1);
            close();
          }}
          desktopOpen={isDesktopOpen}
        />
      )}

      <div
        role="status"
        aria-label="Workspace announcements"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      />

      <main
        id="main-content"
        inert={isRolePreviewOpen}
        data-surface={tier}
        className={`min-w-0 max-w-full min-h-screen pt-14 transition-[padding-left] duration-300 ease-in-out motion-reduce:transition-none lg:pt-[76px] print:min-h-0! print:p-0! print:m-0! ${
          isDesktopOpen ? "lg:pl-[264px]" : "lg:pl-[88px]"
        } ${showFloorTabBar ? "pb-[calc(6rem+env(safe-area-inset-bottom))]" : "lg:pb-6"} ${
          tier === "floor" ? "bg-surface" : "bg-background"
        }`}
      >
        <div
          className={
            tier === "floor"
              ? "min-w-0 max-w-full px-floor-padding py-5 lg:px-office-margin lg:py-6 print:p-0! print:m-0!"
              : "min-w-0 max-w-full px-4 py-5 md:px-6 lg:px-office-margin lg:py-6 print:p-0! print:m-0!"
          }
        >
          {!isRolePreviewOpen && children}
        </div>
      </main>
      {isRolePreviewOpen && context?.activeRoleKeys.includes("supervisor") && (
        <RolePreviewPanel
          myViewGrants={context.grants}
          onClose={() => {
            setIsRolePreviewOpen(false);
            window.requestAnimationFrame(() => accountMenuTriggerRef.current?.focus());
          }}
        />
      )}
      <IdleSessionTracker tier={tier} />
      {!isRolePreviewOpen && <AssistantLauncher floor={tier === "floor"} scanFlow={isScanLoopRoute(pathname)} desktopSidebarOpen={isDesktopOpen} openRequest={assistantOpenRequest} />}
    </>
  );
}

function getPageTitle(pathname: string): string {
  if (pathname === "/") return "Overview Dashboard";
  if (pathname.startsWith("/reports")) return "Reports & Analytics";
  if (pathname.startsWith("/receiving")) return "Receiving / Incoming";
  if (pathname.startsWith("/inventory")) return "Master Inventory";
  if (pathname.startsWith("/outgoing") || pathname.startsWith("/pick-lists")) return "Picking & Dispatch";
  if (pathname.startsWith("/transfers")) return "Transfers";
  if (pathname.startsWith("/inspection")) return "Inspection";
  if (pathname.startsWith("/approvals")) return "Approvals";
  if (pathname.startsWith("/enrollment")) return "Data Management";
  if (pathname.startsWith("/master-data/parties")) return "Organizations";
  if (pathname.startsWith("/master-data/items")) return "Items (Inventory Model)";
  if (pathname.startsWith("/master-data/locations")) return "Locations";
  if (pathname.startsWith("/billing-pricing")) return "Billing & Pricing";
  if (pathname.startsWith("/documents")) return "Documents";
  if (pathname.startsWith("/portal")) return "Organization Portal";
  if (pathname.startsWith("/settings")) return "Settings";
  if (pathname.startsWith("/profile")) return "Profile";
  return "Dyna-Serv WIMS";
}
