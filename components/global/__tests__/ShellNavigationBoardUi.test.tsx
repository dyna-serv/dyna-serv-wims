// @vitest-environment jsdom
//
// RED-step tests for BoardUI adoption slice 2 (sidebar / shell).
//
// Governed by:
// - specs/00-steering/boardui-adoption-amendment.md (Approved 2026-12-11,
//   decisions C1-C5 in revision-log.md).
// - specs/00-steering/boardui-slice-plan.md, slice 2: the BoardUI sidebar
//   replaces only the office/party desktop sidebar and its narrow-screen
//   overlay. The floor bottom tab bar keeps its structure and behaviour and
//   is only restyled with the same tokens.
// - specs/00-steering/ui-ux-design-plan.md §3: floor targets >= 56px,
//   primary >= 64px, floor text >= 16px, no glass/backdrop-blur, no raw hex
//   outside the theme block.
//
// ShellNavigation.test.tsx already covers the navigation registry, role
// filtering, active-route matching, shortcuts and the drag sheet. This file
// covers only what slice 2 changes: the panel's BoardUI surface, the BoardUI
// selected-row treatment, the counter/kbd pills, and the guard rails that the
// restyle must not break.

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type AnchorHTMLAttributes, type MouseEventHandler, type ReactNode } from "react";
import type { AuthorizationContext } from "@/lib/rbac/session";
import { ShellNavigation } from "@/components/global/ShellNavigation";

const push = vi.fn();
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    onClick,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode }) =>
    createElement<AnchorHTMLAttributes<HTMLAnchorElement>>("a", {
      ...props,
      href,
      onClick: (event) => {
        event.preventDefault();
        (onClick as MouseEventHandler<HTMLAnchorElement> | undefined)?.(event);
      },
    }, children),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

const officeContext: Pick<AuthorizationContext, "grants"> = {
  grants: [
    { resource: "pick_list", action: "read", scopeKind: "global" },
    { resource: "documents", action: "read", scopeKind: "global" },
  ],
};

const approverContext: Pick<AuthorizationContext, "grants"> = {
  grants: [
    { resource: "pick_list", action: "read", scopeKind: "global" },
    { resource: "fifo_override", action: "approve", scopeKind: "global" },
  ],
};

// Enough floor-surface grants that the tab bar overflows into "More".
const floorManyEntriesContext: Pick<AuthorizationContext, "grants"> = {
  grants: [
    { resource: "receiving", action: "view", scopeKind: "global" },
    { resource: "pick_list", action: "read", scopeKind: "global" },
    { resource: "pick_list", action: "execute", scopeKind: "global" },
    { resource: "inspection", action: "perform", scopeKind: "global" },
    { resource: "transfer", action: "view", scopeKind: "global" },
  ],
};

const REPO_ROOT = path.resolve(__dirname, "../../..");

function sourceOf(relativePath: string): string {
  return readFileSync(path.join(REPO_ROOT, relativePath), "utf8");
}

// Files this slice writes or rewrites. Every visual value in them must come
// from a token in app/globals.css's @theme block.
const SLICE_SOURCE_FILES = [
  "components/global/ShellNavigation.tsx",
  "components/global/BoardUiSidebar.tsx",
  "components/ui/Counter.tsx",
  "components/ui/Kbd.tsx",
];

describe("desktop control center sidebar", () => {
  it("contains the unchanged logo in the full-height navy sidebar in both widths", () => {
    const { rerender } = render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/" desktopOpen />,
    );

    let sidebar = screen.getByTestId("desktop-sidebar");
    let brand = within(sidebar).getByTestId("desktop-brand-panel");
    expect(sidebar.className).toContain("lg:top-0");
    const expandedBadge = brand.querySelector('[class*="logoBadge"]');
    expect(expandedBadge).toBeInTheDocument();
    expect(expandedBadge?.className).toContain("logoBadge");
    expect(expandedBadge?.querySelector("img")).toHaveAttribute("src", expect.stringContaining("logo-hd.png"));
    expect(expandedBadge?.querySelector("img")).toHaveClass("object-contain");
    expect(within(brand).getByText("Dyna-Serv WIMS")).toBeInTheDocument();
    expect(sourceOf("components/global/ControlCenterSidebar.module.css")).not.toContain("width: calc(100% + 1rem)");

    rerender(
      <ShellNavigation tier="office" context={officeContext} currentPath="/" desktopOpen={false} />,
    );
    sidebar = screen.getByTestId("desktop-sidebar");
    brand = within(sidebar).getByTestId("desktop-brand-panel");
    expect(brand.className).toContain("justify-center");
    const collapsedBadge = brand.querySelector('[class*="logoBadge"]');
    expect(collapsedBadge).toBeInTheDocument();
    expect(collapsedBadge?.querySelector("img")).toHaveAttribute("src", expect.stringContaining("logo-hd.png"));
    expect(collapsedBadge?.querySelector("img")).toHaveClass("object-contain");
    expect(within(brand).getByText("Dyna-Serv WIMS").closest('[aria-hidden="true"]')).toBeInTheDocument();
    expect(expandedBadge?.className).toBe(collapsedBadge?.className);
  });

  it("fills only the exposed top-right corner with the header surface", () => {
    const { rerender } = render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/" desktopOpen={false} />,
    );
    const corner = screen.getByTestId("desktop-sidebar-top-corner");
    expect(screen.getByTestId("desktop-sidebar")).toContainElement(corner);
    expect(corner).toHaveAttribute("aria-hidden", "true");
    const css = sourceOf("components/global/ControlCenterSidebar.module.css");
    expect(css).toContain("top: 0;");
    expect(css).toContain("right: 0;");
    expect(css).toContain("width: 1.5rem;");
    expect(css).toContain("height: 1.5rem;");
    expect(css).toContain("background: radial-gradient(circle at bottom left, transparent 1.5rem, var(--color-surface)");
    rerender(<ShellNavigation tier="office" context={officeContext} currentPath="/" desktopOpen />);
    expect(screen.getByTestId("desktop-sidebar")).toContainElement(corner);
  });

  it("renders the office sidebar with the navy control-center panel treatment", () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" desktopOpen />,
    );

    const sidebar = screen.getByTestId("desktop-sidebar");
    expect(sidebar.className).toContain("panel");
    const sidebarCss = sourceOf("components/global/ControlCenterSidebar.module.css");
    expect(sidebarCss).toContain("linear-gradient");
    expect(sidebarCss).toContain("border-radius: 0 1.5rem 1.5rem 0");
    expect(sidebarCss).toContain("aspect-ratio: 1 / 1");
    expect(sidebarCss).toContain("border-radius: 50%");
    expect(sidebarCss).toContain("background-color: var(--color-surface-white)");
    expect(sidebarCss).toContain("color: white !important");
    expect(sidebarCss.match(/border: 2px solid/g)).toHaveLength(2);
    expect(sidebarCss).toContain("overflow-y: auto");
    expect(sidebarCss).toContain("overscroll-behavior-y: contain");
    expect(sidebarCss).toContain(".navScroll:focus-visible");
  });

  it("keeps the same entries per role after the restyle (registry filtering is untouched)", () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" desktopOpen />,
    );

    expect(screen.getByTestId("nav-entry-root")).toBeInTheDocument();
    expect(screen.getByTestId("nav-entry-inventory")).toBeInTheDocument();
    expect(screen.getByTestId("nav-entry-documents")).toBeInTheDocument();
    // No grant for receiving in this context: still hidden, not disabled.
    expect(screen.queryByTestId("nav-entry-receiving")).not.toBeInTheDocument();
  });

  it("keeps the selected rounded pill inside the navy sidebar and hides its chevron", () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" desktopOpen />,
    );

    const active = screen.getByTestId("nav-entry-inventory");
    expect(active).toHaveAttribute("aria-current", "page");
    expect(active.className).toContain("rowActive");
    expect(Array.from(active.querySelectorAll("svg")).at(-1)?.getAttribute("class")).toContain("activeChevron");

    const inactive = screen.getByTestId("nav-entry-root");
    expect(inactive).not.toHaveAttribute("aria-current");
    expect(inactive.className).toContain("row");
    expect(inactive.className).not.toContain("rowActive");
    const sidebarCss = sourceOf("components/global/ControlCenterSidebar.module.css");
    expect(sidebarCss).toContain("border-radius: 9999px !important");
    expect(sidebarCss).toContain("color-mix(in srgb, var(--color-primary) 28%, var(--color-brand-navy))");
    expect(sidebarCss).not.toContain("::before");
    expect(sidebarCss).not.toContain("::after");
    expect(sidebarCss).not.toContain("margin-right: calc(");
    expect(sidebarCss).not.toContain("background: var(--color-background)");
  });

  it("centers the contained active pill around the collapsed icon", () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" desktopOpen={false} />,
    );

    const active = screen.getByTestId("nav-entry-inventory");
    expect(active).toHaveAttribute("aria-current", "page");
    expect(active.className).toContain("rowCollapsedActive");
    const sidebarCss = sourceOf("components/global/ControlCenterSidebar.module.css");
    expect(sidebarCss).toContain("width: 2.75rem !important");
    expect(sidebarCss).toContain("margin: 0 auto !important");
    expect(sidebarCss).not.toContain("--control-center-collapsed-row-extension");
    expect(active).toHaveAccessibleName(/^Master Inventory/);
  });

  // The Ctrl+digit hint surfaces in the collapsed rail's tooltip. Slice 2
  // keeps where it appears and only restyles the pill.
  it("renders the shortcut hint as the BoardUI kbd pill in the collapsed rail's tooltip", async () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" desktopOpen={false} />,
    );

    fireEvent.mouseEnter(screen.getByTestId("nav-entry-root"));
    const tooltip = await screen.findByRole("tooltip");

    const kbd = tooltip.querySelector("kbd");
    expect(kbd).not.toBeNull();
    expect(kbd!.textContent).toMatch(/^Ctrl\+/);
    expect(kbd!.className).toContain("bg-kbd-background");
  });

  it("renders the approval count as the BoardUI counter pill in the brand error token", () => {
    render(
      <ShellNavigation
        tier="office"
        context={approverContext}
        currentPath="/inventory"
        desktopOpen
        pendingApprovalCount={7}
      />,
    );

    const badge = screen.getByTestId("approval-count-badge");
    expect(badge).toHaveTextContent("7");
    expect(badge.className).toContain("bg-error");
    expect(badge.className).not.toMatch(/#[0-9a-fA-F]{3,8}/);
  });

  it("keeps the collapsed rail's counter badge visible and tokenised", () => {
    render(
      <ShellNavigation
        tier="office"
        context={approverContext}
        currentPath="/inventory"
        pendingApprovalCount={3}
      />,
    );

    const badge = screen.getByTestId("approval-count-badge");
    expect(badge).toHaveTextContent("3");
    expect(badge.className).toContain("bg-error");
    expect(badge.className).toContain("right-0 top-0");
  });
});

describe("BoardUI slice 2 — floor bottom tab bar is restyled, never replaced", () => {
  it("still renders the floor tab bar with its primary entries and the More control", () => {
    render(
      <ShellNavigation tier="floor" context={floorManyEntriesContext} currentPath="/receiving" />,
    );

    const tabBar = screen.getByTestId("floor-tab-bar");
    expect(tabBar.tagName).toBe("NAV");
    expect(within(tabBar).getByTestId("nav-entry-receiving")).toBeInTheDocument();
    expect(within(tabBar).getByRole("button", { name: /more navigation options/i })).toBeInTheDocument();
    expect(screen.queryByTestId("desktop-sidebar")).not.toBeInTheDocument();
  });

  it("keeps every floor tab target at or above the 56px floor minimum", () => {
    render(
      <ShellNavigation tier="floor" context={floorManyEntriesContext} currentPath="/receiving" />,
    );

    const tabBar = screen.getByTestId("floor-tab-bar");
    const targets = [
      ...within(tabBar).getAllByRole("link"),
      ...within(tabBar).getAllByRole("button"),
    ];
    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) {
      expect(target.className).toContain("min-h-14");
    }
  });

  it("uses the same panel tokens on the floor tab bar as on the office panel", () => {
    render(
      <ShellNavigation tier="floor" context={floorManyEntriesContext} currentPath="/receiving" />,
    );

    const tabBar = screen.getByTestId("floor-tab-bar");
    expect(tabBar.className).toContain("bg-surface");
    expect(tabBar.className).toContain("shadow-sidebar");
  });
});

describe("BoardUI slice 2 — floor rules survive the restyle", () => {
  it("renders no glass or blur surface in the office sidebar", () => {
    const { container } = render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" desktopOpen />,
    );

    const markup = container.innerHTML;
    expect(markup).not.toContain("backdrop-blur");
    expect(markup).not.toContain("blur-[");
  });

  it("renders no glass or blur surface in the floor navigation sheet", async () => {
    const user = userEvent.setup();
    render(
      <ShellNavigation tier="floor" context={floorManyEntriesContext} currentPath="/receiving" />,
    );
    await user.click(screen.getByRole("button", { name: /more navigation options/i }));

    const dialog = screen.getByRole("dialog", { name: /navigation menu/i });
    expect(dialog.innerHTML).not.toContain("backdrop-blur");
    expect(dialog.innerHTML).not.toContain("blur-[");
  });

  it("writes no raw hex colour in any file this slice owns", () => {
    for (const file of SLICE_SOURCE_FILES) {
      const source = sourceOf(file);
      const hex = source.match(/#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?\b/g) ?? [];
      expect(hex, `${file} must take every colour from a token`).toEqual([]);
    }
  });

  it("names its BoardUI provenance in every copied file (decision C5)", () => {
    for (const file of ["components/global/BoardUiSidebar.tsx", "components/ui/Counter.tsx", "components/ui/Kbd.tsx", "lib/ui/cx.ts"]) {
      const source = sourceOf(file);
      expect(source, `${file} must cite its registry source`).toContain("https://www.boardui.com/r/");
      expect(source, `${file} must record the fetch date`).toContain("2026-12-11");
    }
  });
});
