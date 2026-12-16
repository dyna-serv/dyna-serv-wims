// Secondary settings navigation.
//
// Traceability: specs/21-user-profile-and-settings/design.md §1.2 — "The
// settings area requires deeper navigation to manage the warehouse system. It
// will employ a secondary left-rail navigation pattern inside the main app
// shell", with the rail order Team / Security / General.
//
// The previous build rendered a horizontal top tab bar with no icons, no
// descriptions and no grouping (specs/00-steering/settings-page-audit-2026-12-11.md
// finding X5). This restores the specified left rail on `md` and up, and keeps
// a horizontal scroller below that, where a rail would eat the width an office
// form needs. Items are grouped so the area reads as two concerns — who can
// get in, and how the warehouse runs — rather than three flat links.

"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Users, ShieldCheck, SlidersHorizontal, Loader2 } from "@/components/ui/icons";
import { Text } from "@/components/ui/Typography";
import settingsScope from "./UserSettingsScope.module.css";

const SETTINGS_NAV_GROUPS = [
  {
    id: "access",
    label: "Access",
    items: [
      {
        id: "team",
        label: "Team & roles",
        description: "Accounts, invitations, and permissions",
        href: "/settings/team",
        Icon: Users,
      },
      {
        id: "security",
        label: "Security",
        description: "Network, passwords, sessions, audit",
        href: "/settings/security",
        Icon: ShieldCheck,
      },
    ],
  },
  {
    id: "operations",
    label: "Operations",
    items: [
      {
        id: "general",
        label: "General",
        description: "Identity, localization, scanner, documents",
        href: "/settings/general",
        Icon: SlidersHorizontal,
      },
    ],
  },
] as const;

export function SettingsNav() {
  const pathname = usePathname();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  const isActive = (href: string) => pathname === href || pathname?.startsWith(`${href}/`);

  const navigate = (href: string, event: React.MouseEvent) => {
    event.preventDefault();
    if (isActive(href)) return;
    setPendingHref(href);
    startTransition(() => router.push(href));
  };

  return (
    <nav
      aria-label="Settings"
      data-testid="settings-nav"
      data-user-settings-surface="office"
      className={`${settingsScope.scope} min-w-0 shrink-0 border-b border-border md:sticky md:top-14 md:max-h-[calc(100dvh-56px)] md:self-start md:overflow-y-auto md:overscroll-contain md:w-64 md:border-b-0 md:border-r md:py-2 lg:top-[76px] lg:max-h-[calc(100dvh-76px)]`}
    >
      <div className="flex gap-6 overflow-x-auto px-1 md:flex-col md:gap-6 md:overflow-visible md:px-0 md:pr-4">
        {SETTINGS_NAV_GROUPS.map((group) => (
          <div key={group.id} className="min-w-0 md:space-y-1">
            <Text
              size="sm"
              variant="secondary"
              weight="semibold"
              className="hidden px-3 uppercase tracking-wide md:block"
            >
              {group.label}
            </Text>
            <ul className="flex gap-2 md:flex-col md:gap-0.5">
              {group.items.map((item) => {
                const active = isActive(item.href);
                const loading = isPending && pendingHref === item.href;
                return (
                  <li key={item.id} className="min-w-0">
                    <Link
                      href={item.href}
                      onClick={(event) => navigate(item.href, event)}
                      data-testid={`settings-nav-${item.id}`}
                      aria-current={active ? "page" : undefined}
                      className={`flex min-h-11 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary md:whitespace-normal ${
                        active
                          ? "bg-background text-heading md:border-l-2 md:border-primary md:rounded-l-none"
                          : "text-text-primary hover:bg-background"
                      }`}
                    >
                      <item.Icon
                        className={`h-4 w-4 shrink-0 ${active ? "text-primary" : "text-text-secondary"}`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 font-label text-body-sm font-semibold">
                          {item.label}
                          {loading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
                          ) : null}
                        </span>
                        <span className="hidden font-body text-body-sm text-text-secondary md:block">
                          {item.description}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
