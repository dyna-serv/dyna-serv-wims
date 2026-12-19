// @vitest-environment jsdom
//
// RED-step test for `components/global/ShellNavigation.tsx`, which does
// not exist yet. Covers: correct nav-entry set from
// `lib/shell/navigation.ts`, active-entry marking via
// `lib/shell/active-route.ts`, and the floor-vs-office presentation split
// from `lib/shell/surface.ts`.
//
// Traceability:
// - specs/05-ui-shell-and-navigation/design.md §4 (shell composition:
//   `DesktopSidebar` and `MobileFloorNavigation` are alternate
//   presentations of the same navigation registry) and §3.3 ("Floor
//   routes... The persistent desktop sidebar is not rendered").
// - specs/05-ui-shell-and-navigation/requirements.md R3.4 (navigation
//   visibility derived from server-provided effective capability
//   context), R3.6 (nested/dynamic-segment active matching), R3.7 (active
//   destination has a non-color signal), R4.1/R4.2 (office sidebar vs. no
//   persistent floor sidebar).
//
// Assumed component contract (RED-step decision):
//   export function ShellNavigation(props: {
//     tier: SessionPresentationTier; // "floor" | "office" | "party"
//     context: Pick<AuthorizationContext, "grants">;
//     currentPath: string;
//   }): JSX.Element
//   - tier === "floor": renders exactly one root marked
//     `data-testid="floor-tab-bar"`, and never renders any element with
//     `data-testid="desktop-sidebar"`.
//   - tier === "office" or "party": renders exactly one root marked
//     `data-testid="desktop-sidebar"`, and never renders
//     `data-testid="floor-tab-bar"`.
//   - Each visible NavigationEntry renders as a link
//     `data-testid={`nav-entry-${entry.id}`}`; the active entry (per
//     lib/shell/active-route.ts#resolveActiveRouteId) carries
//     `aria-current="page"` — a non-color signal per R3.7. Non-active
//     entries do not carry `aria-current`.
//   - `featureStatus: "planned"` entries (registry.ts) never render a
//     live link (design.md §5's registry rule), and entries whose
//     capability the context does not grant are omitted entirely (never
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

const receivingOnlyContext: Pick<AuthorizationContext, "grants"> = {
  grants: [{ resource: "receiving", action: "view", scopeKind: "global" }],
};

const officeContext: Pick<AuthorizationContext, "grants"> = {
  grants: [
    // 2026-08-08: corrected from "inventory.read" -- the "/inventory" route
    // (registry id "inventory") requires "pick_list.read", not "inventory.read".
    // See revision-log.md. 2026-08-09: path restored to "/inventory" after
    // the standalone /pick-lists and /outgoing-ledger routes were merged
    // into inventory/page.tsx.
    { resource: "pick_list", action: "read", scopeKind: "global" },
    { resource: "documents", action: "read", scopeKind: "global" },
  ],
};

describe("mobile navigation sheet drag handle", () => {
  beforeEach(() => {
    // jsdom lacks PointerEvent and pointer capture; preserve browser pointer
    // identity and coordinates so these tests exercise the complete gesture.
    class TestPointerEvent extends MouseEvent {
      pointerId: number;
      isPrimary: boolean;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
        this.isPrimary = init.isPrimary ?? true;
      }
    }
    vi.stubGlobal("PointerEvent", TestPointerEvent);
    vi.stubGlobal("innerHeight", 800);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function openSheet() {
    const onClose = vi.fn();
    render(<ShellNavigation tier="office" context={officeContext} currentPath="/inventory" mobileNavOpen onCloseMobileNav={onClose} />);
    const dialog = screen.getByRole("dialog", { name: /navigation menu/i });
    const handle = within(dialog).getByRole("slider", { name: /resize navigation menu/i });
    const sheet = handle.parentElement!;
    const capture = vi.fn();
    const release = vi.fn();
    Object.defineProperty(handle, "setPointerCapture", { value: capture });
    Object.defineProperty(handle, "releasePointerCapture", { value: release });
    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({ height: 800 } as DOMRect);
    vi.spyOn(sheet, "getBoundingClientRect").mockReturnValue({ height: 680 } as DOMRect);
    // ShellNavigation also requests closing transient navigation on mount /
    // route changes. Only count close requests made by the gesture itself.
    onClose.mockClear();
    return { dialog, handle, sheet, capture, release, onClose };
  }

  it("follows the captured pointer upward, then snaps to the expanded height", () => {
    const { handle, sheet, capture, release } = openSheet();
    expect(sheet.style.height).toBe("85dvh");
    fireEvent.pointerDown(handle, { pointerId: 7, clientY: 200, button: 0 });
    expect(capture).toHaveBeenCalledWith(7);
    fireEvent.pointerMove(handle, { pointerId: 7, clientY: 140 });
    expect(sheet.style.height).toBe("740px");
    fireEvent.pointerUp(handle, { pointerId: 7, clientY: 140 });
    expect(sheet.style.height).toBe("95dvh");
    expect(handle).toHaveAttribute("aria-valuenow", "95");
    expect(release).toHaveBeenCalledWith(7);
  });

  it("shrinks on a downward drag and dismisses when pulled below the closing threshold", () => {
    const { handle, sheet, onClose } = openSheet();
    fireEvent.pointerDown(handle, { clientY: 100, button: 0 });
    fireEvent.pointerMove(handle, { clientY: 340 });
    expect(sheet.style.height).toBe("440px");
    fireEvent.pointerUp(handle, { clientY: 340 });
    expect(sheet.style.height).toBe("55dvh");
    expect(onClose).not.toHaveBeenCalled();
    // Measure the new resting height for the next gesture.
    vi.mocked(sheet.getBoundingClientRect).mockReturnValue({ height: 440 } as DOMRect);
    fireEvent.pointerDown(handle, { clientY: 100, button: 0 });
    fireEvent.pointerUp(handle, { clientY: 300 });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("can interrupt a snap animation without mistaking the animated sheet for the viewport", () => {
    const { handle, sheet } = openSheet();
    fireEvent.keyDown(handle, { key: "End" });
    // 600px is an intermediate animated height on the way to 95dvh.
    vi.mocked(sheet.getBoundingClientRect).mockReturnValue({ height: 600 } as DOMRect);
    fireEvent.pointerDown(handle, { clientY: 100, button: 0 });
    expect(sheet.style.height).toBe("600px");
    fireEvent.pointerUp(handle, { clientY: 100 });
    // 600/800 = 75%, nearest to 85%, not the previous target of 95%.
    expect(sheet.style.height).toBe("85dvh");
  });

  it.each(["pointerCancel", "lostPointerCapture"] as const)("restores the resting height on %s without closing", (eventName) => {
    const { handle, sheet, onClose } = openSheet();
    fireEvent.pointerDown(handle, { clientY: 100, button: 0 });
    fireEvent.pointerMove(handle, { clientY: 650 });
    fireEvent[eventName](handle, { pointerId: 1 });
    expect(sheet.style.height).toBe("85dvh");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("ignores right clicks, secondary pointers and events belonging to another finger", () => {
    const { handle, sheet, capture, onClose } = openSheet();
    fireEvent.pointerDown(handle, { pointerId: 1, clientY: 100, button: 2 });
    fireEvent.pointerDown(handle, { pointerId: 2, clientY: 100, button: 0, isPrimary: false });
    expect(capture).not.toHaveBeenCalled();
    fireEvent.pointerDown(handle, { pointerId: 1, clientY: 100, button: 0 });
    fireEvent.pointerDown(handle, { pointerId: 2, clientY: 100, button: 0 });
    fireEvent.pointerMove(handle, { pointerId: 2, clientY: 750 });
    fireEvent.pointerUp(handle, { pointerId: 2, clientY: 750 });
    expect(sheet.style.height).toBe("680px");
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 100 });
    expect(sheet.style.height).toBe("85dvh");
  });

  it("supports keyboard sizing and preserves Escape dismissal", () => {
    const { handle, sheet, onClose } = openSheet();
    expect(handle).toHaveAttribute("aria-orientation", "vertical");
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(sheet.style.height).toBe("95dvh");
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(sheet.style.height).toBe("85dvh");
    fireEvent.keyDown(handle, { key: "Home" });
    expect(sheet.style.height).toBe("55dvh");
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(sheet.style.height).toBe("55dvh");
    fireEvent.keyDown(handle, { key: "End" });
    expect(sheet.style.height).toBe("95dvh");
    fireEvent.keyDown(handle, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("keeps dragging on the handle separate from scrolling the navigation list", () => {
    const { dialog, handle, sheet, capture } = openSheet();
    const list = dialog.querySelector(".overflow-y-auto")!;
    fireEvent.pointerDown(list, { clientY: 200, button: 0 });
    fireEvent.pointerMove(list, { clientY: 100 });
    fireEvent.pointerUp(list, { clientY: 100 });
    expect(capture).not.toHaveBeenCalled();
    expect(sheet.style.height).toBe("85dvh");
    expect(handle).toHaveClass("touch-none", "min-h-14");
    expect(list).toHaveClass("min-h-0", "overscroll-contain");
    expect(list).not.toHaveClass("touch-none");
  });
});

describe("ShellNavigation (surface.ts tier -> presentation split)", () => {
  it("hides on downward page scroll and returns on upward scroll, top, keyboard, and route changes", () => {
    const scroll = (y: number) => {
      vi.spyOn(window, "scrollY", "get").mockReturnValue(y);
      fireEvent.scroll(window);
    };
    vi.spyOn(window, "scrollY", "get").mockReturnValue(0);
    const { rerender, unmount } = render(
      <ShellNavigation tier="floor" context={receivingOnlyContext} currentPath="/receiving" />,
    );
    const bar = screen.getByTestId("floor-tab-bar");
    scroll(100);
    expect(bar).toHaveAttribute("aria-hidden", "true");
    expect(bar).toHaveAttribute("inert");
    scroll(97);
    expect(bar).toHaveAttribute("aria-hidden", "true");
    scroll(85);
    expect(bar).not.toHaveAttribute("aria-hidden");
    scroll(150);
    fireEvent.keyDown(document.body, { key: "Tab" });
    expect(bar).not.toHaveAttribute("aria-hidden");
    scroll(200);
    rerender(<ShellNavigation tier="floor" context={receivingOnlyContext} currentPath="/inventory" />);
    expect(bar).not.toHaveAttribute("aria-hidden");
    scroll(300);
    scroll(0);
    expect(bar).not.toHaveAttribute("aria-hidden");
    expect(bar).not.toHaveAttribute("inert");
    const link = within(bar).getAllByRole("link")[0];
    fireEvent.keyDown(document.body, { key: "Tab" });
    link.focus();
    scroll(100);
    expect(bar).not.toHaveAttribute("aria-hidden");
    fireEvent.pointerDown(link);
    scroll(150);
    expect(bar).toHaveAttribute("aria-hidden", "true");
    unmount();
    vi.restoreAllMocks();
  });

  it("renders the floor bottom tab bar, never the desktop sidebar, for tier='floor'", () => {
    render(
      <ShellNavigation
        tier="floor"
        context={receivingOnlyContext}
        currentPath="/receiving"
      />,
    );
    expect(screen.getByTestId("floor-tab-bar")).toBeInTheDocument();
    expect(screen.queryByTestId("desktop-sidebar")).not.toBeInTheDocument();
  });

  it("renders the desktop sidebar, never the floor tab bar, for tier='office'", () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" desktopOpen />,
    );
    expect(screen.getByTestId("desktop-sidebar")).toBeInTheDocument();
    expect(screen.queryByTestId("floor-tab-bar")).not.toBeInTheDocument();
  });

  it("enables vertical scrolling in desktop sidebar navigation for viewport flexibility", () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" desktopOpen />,
    );

    const sidebar = screen.getByTestId("desktop-sidebar");
    expect(sidebar).toHaveClass("lg:fixed");
    expect(sidebar.querySelector(".overflow-y-auto")).not.toBeNull();
  });

  it("renders the desktop sidebar (office composition) for tier='party', per design.md §3.3", () => {
    render(
      <ShellNavigation
        tier="party"
        context={{ grants: [{ resource: "documents", action: "read", scopeKind: "global" }] }}
        currentPath="/portal/documents"
      />,
    );
    expect(screen.getByTestId("desktop-sidebar")).toBeInTheDocument();
    expect(screen.queryByTestId("floor-tab-bar")).not.toBeInTheDocument();
  });

  it("desktop sidebar defaults to collapsed icon mode when desktopOpen is omitted", () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" />,
    );
    const sidebar = screen.getByTestId("desktop-sidebar");
    expect(sidebar.className).toContain("lg:flex");
    expect(sidebar.className).toContain("lg:w-[78px]");
    expect(sidebar.className).not.toContain("lg:hidden");
    expect(sidebar).not.toHaveAttribute("aria-hidden", "true");
  });

  it("desktop sidebar switches to the 78px mini icon rail when desktopOpen=false", () => {
    render(
      <ShellNavigation
        tier="office"
        context={officeContext}
        currentPath="/inventory"
        desktopOpen={false}
      />,
    );
    const sidebar = screen.getByTestId("desktop-sidebar");
    expect(sidebar.className).toContain("lg:w-[78px]");
  });

  it("omits nav entries the context has no grant for (R3.4 — hidden, not disabled)", () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" />,
    );
    // officeContext holds pick_list.read and documents.read only; it does
    // NOT hold fifo_override.approve (/approvals) or parties.read
    // (/master-data/parties) — those entries must not render at all.
    // `/documents` itself is `launchStatus: "planned"` (not yet built), so
    // even though documents.read is granted, that entry is correctly
    // omitted too. `/inventory` (also pick_list.read, and
    // `launchStatus: "launch"`) is the sole remaining assertion proving
    // "granted AND launched -> visible" -- the former standalone
    // `/outgoing-ledger` route this test also asserted on was merged into
    // `/inventory`'s Ledger tab (2026-08-09) and no longer exists as its
    // own registry row.
    expect(screen.queryByTestId("nav-entry-approvals")).not.toBeInTheDocument();
    expect(screen.queryByTestId("nav-entry-parties")).not.toBeInTheDocument();
    expect(screen.getByTestId("nav-entry-inventory")).toBeInTheDocument();
  });

  it("keeps Receiving highlighted for a dynamic receiving-detail route (R3.6/R3.7)", () => {
    const contextWithReceiving: Pick<AuthorizationContext, "grants"> = {
      grants: [{ resource: "receiving", action: "view", scopeKind: "global" }],
    };
    render(
      <ShellNavigation
        tier="floor"
        context={contextWithReceiving}
        currentPath="/receiving/wrr-123"
      />,
    );
    const receivingLink = screen.getByTestId("nav-entry-receiving");
    expect(receivingLink).toHaveAttribute("aria-current", "page");
  });

  it("gives the active office destination a persistent rail/icon treatment and inactive rows a hover affordance", () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" desktopOpen />,
    );

    const active = screen.getByTestId("nav-entry-inventory");
    const inactive = screen.getByTestId("nav-entry-root");

    expect(active).toHaveAttribute("aria-current", "page");
    expect(active).toHaveAttribute("data-active", "true");
    expect(active.className).toContain("rowActive");
    expect(within(active).getByText("Master Inventory").previousElementSibling?.className).toContain("iconInventory");
    expect(Array.from(active.querySelectorAll("svg")).at(-1)?.getAttribute("class")).toContain("activeChevron");

    expect(inactive).not.toHaveAttribute("aria-current");
    expect(inactive).toHaveAttribute("data-active", "false");
    expect(inactive.className).toContain("row");
  });

  it("keeps compact desktop navigation rows at the approved 44px office target", () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" />,
    );
    expect(screen.getByTestId("nav-entry-inventory").className).toContain("h-11");
  });

  it("never renders a live link for a featureStatus:'planned' registry entry (e.g. /portal/notifications)", () => {
    // /documents flipped planned -> launch with full 5-tab archive support.
    // /portal/notifications is planned (spec 22).
    render(
      <ShellNavigation
        tier="party"
        context={{ grants: [{ resource: "notifications", action: "read", scopeKind: "global" }] }}
        currentPath="/portal"
      />,
    );
    expect(screen.queryByTestId("nav-entry-portal-notifications")).not.toBeInTheDocument();
  });

  it("renders a live link for /documents now that it's launchStatus: 'launch'", () => {
    render(
      <ShellNavigation
        tier="office"
        context={{ grants: [{ resource: "documents", action: "read", scopeKind: "global" }] }}
        currentPath="/inventory"
      />,
    );
    expect(screen.getByTestId("nav-entry-documents")).toBeInTheDocument();
  });

  it("renders a live link for /reports now that it's launchStatus: 'launch' (2026-08-17 stale-flag fix)", () => {
    render(
      <ShellNavigation
        tier="office"
        context={{ grants: [{ resource: "reporting", action: "financial_read", scopeKind: "global" }] }}
        currentPath="/inventory"
      />,
    );
    expect(screen.getByTestId("nav-entry-reports")).toBeInTheDocument();
  });

  it("renders the office sidebar in grouped sections with a header per group (2026-08-09, sidebar reorganization)", () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" desktopOpen />,
    );
    // officeContext holds pick_list.read (-> "Main" group, per the
    // 2026-08-17 sidebar/IA restructure) and documents.read (-> "Reports" group,
    // launchStatus: "launch"). "Account" renders due to /profile (capability:"none", surface:"shared").
    // "System" stays absent since /sync was removed. "Master Data" correctly stays absent --
    // /enrollment and /billing-pricing both require capabilities this
    // context doesn't hold (parties.read / reporting.financial_read).
    expect(screen.getByTestId("nav-group-main")).toBeInTheDocument();
    expect(screen.getByText("Main")).toBeInTheDocument();
    expect(screen.getByTestId("nav-group-reports")).toBeInTheDocument();
    expect(screen.getByText("Reports")).toBeInTheDocument();
    expect(screen.getByTestId("nav-group-account")).toBeInTheDocument();
    expect(screen.getByText("Account")).toBeInTheDocument();
    // No empty-group headers for capabilities this context doesn't hold or empty groups.
    expect(screen.queryByTestId("nav-group-system")).not.toBeInTheDocument();
    expect(screen.queryByTestId("nav-group-master-data")).not.toBeInTheDocument();
  });

  it("never renders group headers for the floor bottom tab bar (grouping is office/party-only)", () => {
    render(
      <ShellNavigation tier="floor" context={receivingOnlyContext} currentPath="/receiving" />,
    );
    // The floor tab bar still renders the "Receiving" nav LINK itself (that's
    // correct, unrelated to grouping) — what must be absent is any
    // `nav-group-*` section-header wrapper around it.
    expect(screen.queryByTestId("nav-group-receiving")).not.toBeInTheDocument();
    expect(document.querySelector('[data-testid^="nav-group-"]')).toBeNull();
  });

  // ---------------------------------------------------------------------
  // Mobile drawer (office/party tiers) — design.md §6: "At narrow mobile
  // widths the sidebar collapses to a hamburger/drawer." ShellChrome owns
  // the open/close state (its header hamburger) and passes it down as
  // `mobileNavOpen`/`onCloseMobileNav`; previously nothing consumed this
  // state at all, so office/party users had no way to reach navigation
  // below the `lg` breakpoint. Fixed 2026-08-12.
  // ---------------------------------------------------------------------

  it("renders no drawer dialog for tier='office' when mobileNavOpen is false or omitted", () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" />,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders the grouped nav inside a dialog drawer for tier='office' when mobileNavOpen is true", () => {
    render(
      <ShellNavigation
        tier="office"
        context={officeContext}
        currentPath="/inventory"
        mobileNavOpen
        onCloseMobileNav={() => { }}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: /navigation menu/i });
    expect(dialog).toBeInTheDocument();
    // Same grouped content the desktop sidebar shows -- nothing reachable
    // on desktop is unreachable in the mobile drawer. (The desktop sidebar
    // itself stays mounted -- CSS `hidden` below `lg`, not removed from the
    // DOM -- so this assertion is scoped to inside the dialog specifically.)
    expect(within(dialog).getByTestId("nav-group-main")).toBeInTheDocument();
  });

  it("renders the drawer for tier='party' too, since party uses the office-shape sidebar (design.md §3.3)", () => {
    render(
      <ShellNavigation
        tier="party"
        context={{ grants: [{ resource: "documents", action: "read", scopeKind: "global" }] }}
        currentPath="/portal/documents"
        mobileNavOpen
        onCloseMobileNav={() => { }}
      />,
    );
    expect(screen.getByRole("dialog", { name: /navigation menu/i })).toBeInTheDocument();
  });

  it("calls onCloseMobileNav when the drawer's close button is activated", async () => {
    const onCloseMobileNav = vi.fn();
    const user = userEvent.setup();
    render(
      <ShellNavigation
        tier="office"
        context={officeContext}
        currentPath="/inventory"
        mobileNavOpen
        onCloseMobileNav={onCloseMobileNav}
      />,
    );
    await user.click(screen.getByRole("button", { name: /close navigation menu/i }));
    expect(onCloseMobileNav).toHaveBeenCalled();
  });

  it("calls onCloseMobileNav when a drawer nav entry is activated (navigate-then-close)", async () => {
    const onCloseMobileNav = vi.fn();
    const user = userEvent.setup();
    render(
      <ShellNavigation
        tier="office"
        context={officeContext}
        currentPath="/inventory"
        mobileNavOpen
        onCloseMobileNav={onCloseMobileNav}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: /navigation menu/i });
    await user.click(within(dialog).getByTestId("nav-entry-inventory"));
    expect(onCloseMobileNav).toHaveBeenCalled();
  });

  it("never renders the floor tab bar's 'More' overlay for tier='office' (that pattern is floor-only)", () => {
    render(
      <ShellNavigation
        tier="office"
        context={officeContext}
        currentPath="/inventory"
        mobileNavOpen
        onCloseMobileNav={() => { }}
      />,
    );
    expect(screen.queryByTestId("floor-tab-bar")).not.toBeInTheDocument();
  });

  // ---------------------------------------------------------------------
  // The persistent floor tab bar keeps the same floor-readable text minimum
  // as the expanded More overlay. Compact wording is handled by the mobile
  // label overrides, not by shrinking the type below the floor minimum.
  // ---------------------------------------------------------------------

  it("renders floor bottom-tab-bar labels at the 16px floor minimum", () => {
    render(
      <ShellNavigation
        tier="floor"
        context={receivingOnlyContext}
        currentPath="/receiving"
      />,
    );
    const receivingLink = screen.getByTestId("nav-entry-receiving");
    const label = within(receivingLink).getByText("Receiving");
    expect(label.className).not.toContain("text-mono-sm");
    expect(label.className).toContain("text-label-xs");
    expect(label.className).not.toContain("text-[11px]");
    expect(label.className).toContain("leading-tight");
  });

  // ---------------------------------------------------------------------
  // Floor text-size floor, "More" overlay case: the primary floor tab-bar
  // fix (above) only corrected the persistent bottom tab bar. The overlay
  // opened from that bar's "More" button reuses `GroupedSections` /
  // `MoreOverlay`, which today hardcode office-tier (14px) text
  // regardless of which tier opened them — the overlay's nav-entry
  // labels, section-group headers, and role-label all still render at
  // sub-16px even in a floor session. R7.4 (requirements.md) requires no
  // text below 16px on floor screens; tasks.md §2 requires this be
  // eliminated wherever floor sessions can reach it, not just on the
  // tab-bar's own primary entries.
  // ---------------------------------------------------------------------

  // Grants enough floor/shared-surface capabilities to produce more than 4
  // navigable floor entries (root, receiving, inventory, outgoing, profile), so
  // the "More" button renders. "outgoing" (surface shared, group "Main") is
  // used as the overlay nav-entry under test since it's guaranteed present
  // past the primary 4.
  const floorManyEntriesContext: Pick<AuthorizationContext, "grants"> = {
    grants: [
      { resource: "receiving", action: "view", scopeKind: "global" },
      { resource: "pick_list", action: "read", scopeKind: "global" },
      { resource: "pick_list", action: "execute", scopeKind: "global" },
      { resource: "inspection", action: "perform", scopeKind: "global" },
      { resource: "transfer", action: "view", scopeKind: "global" },
    ],
  };

  it("renders the floor 'More' overlay's nav-entry labels at 16px minimum (text-mono-md), never the 14px text-label, when opened from a floor session (R7.4)", async () => {
    const user = userEvent.setup();
    render(
      <ShellNavigation tier="floor" context={floorManyEntriesContext} currentPath="/receiving" />,
    );
    await user.click(screen.getByRole("button", { name: /more navigation options/i }));
    const dialog = screen.getByRole("dialog", { name: /navigation menu/i });
    const entryLink = within(dialog).getByTestId("nav-entry-outgoing");
    const label = within(entryLink).getByText("Outgoing");
    expect(label.className).not.toContain("text-label");
    expect(label.className).toContain("text-mono-md");
  });

  it("renders the floor 'More' overlay's section-group header at 16px minimum (text-body-md/text-mono-md), never the 14px text-mono-sm, when opened from a floor session (R7.4)", async () => {
    const user = userEvent.setup();
    render(
      <ShellNavigation tier="floor" context={floorManyEntriesContext} currentPath="/receiving" />,
    );
    await user.click(screen.getByRole("button", { name: /more navigation options/i }));
    const dialog = screen.getByRole("dialog", { name: /navigation menu/i });
    const groupHeader = within(dialog).getByTestId("nav-group-main");
    expect(groupHeader.className).not.toContain("text-mono-sm");
    expect(groupHeader.className).toContain("text-mono-md");
  });

  it("renders the floor 'More' overlay's role-label at 16px minimum (text-body-md), never the 14px text-body-sm, when opened from a floor session (R7.4)", async () => {
    const user = userEvent.setup();
    render(
      <ShellNavigation tier="floor" context={floorManyEntriesContext} currentPath="/receiving" />,
    );
    await user.click(screen.getByRole("button", { name: /more navigation options/i }));
    const dialog = screen.getByRole("dialog", { name: /navigation menu/i });
    // Role-label sits in the same header row as the display-name; select
    // it via its sibling text node (roleDisplayLabel([]) resolves to a
    // non-empty string per lib/shell/surface.ts).
    const header = dialog.querySelector('[class*="border-b"]');
    expect(header).not.toBeNull();
    const roleLabelEl = header!.querySelector("p.truncate.font-body");
    expect(roleLabelEl).not.toBeNull();
    expect(roleLabelEl!.className).not.toContain("text-body-sm");
    expect(roleLabelEl!.className).toContain("text-body-md");
  });

  it("still allows the office desktop sidebar's grouped section text at 14px (office-only, not floor-reachable)", () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" desktopOpen />,
    );
    const groupHeader = screen.getByTestId("nav-group-main");
    expect(groupHeader.className).toContain("text-mono-sm");
  });

  // ---------------------------------------------------------------------
  // Scan-loop navigation suppression: requirements.md R4.3 ("During an
  // active scan-driven floor flow, navigation SHALL be completely hidden
  // ... Bottom tabs appear only between scan steps.") and tasks.md §4
  // ("Implement mobile/floor navigation: bottom tab bar between steps,
  // completely hidden navigation during active scan loops.").
  //
  // Confirmed 2026-08-16 decision: hides for the ENTIRE duration one of
  // the 5 scan-flow pages is open (pure route-based check via
  // lib/shell/scan-loop.ts#isScanLoopRoute, not per-scan-step state), and
  // reappears once the user navigates away to any other page. Tested here
  // only for tier="floor" -- the floor bottom tab bar is the surface this
  // rule applies to.
  // ---------------------------------------------------------------------

  const scanLoopPaths = [
    "/receiving/wrr-123/receive",
    "/pick-lists/PL-2026-777/pick",
    "/pick-lists/PL-2026-777/dispatch",
    "/transfers/TR-2026-004/execute",
    "/transfers/TR-2026-004/inspect",
  ];

  it.each(scanLoopPaths)(
    "does not render the floor tab bar at all for tier='floor' while on the scan-flow route %s (R4.3)",
    (scanLoopPath) => {
      render(
        <ShellNavigation
          tier="floor"
          context={floorManyEntriesContext}
          currentPath={scanLoopPath}
        />,
      );
      expect(screen.queryByTestId("floor-tab-bar")).not.toBeInTheDocument();
    },
  );

  it("still renders the floor tab bar for tier='floor' on an ordinary floor path that is not a scan-flow route (regression guard)", () => {
    render(
      <ShellNavigation tier="floor" context={receivingOnlyContext} currentPath="/receiving" />,
    );
    expect(screen.getByTestId("floor-tab-bar")).toBeInTheDocument();
  });

  it("still renders the floor tab bar for tier='floor' on a receiving detail page that has not yet entered the receive scan flow (near-miss regression guard)", () => {
    render(
      <ShellNavigation
        tier="floor"
        context={receivingOnlyContext}
        currentPath="/receiving/wrr-123"
      />,
    );
    expect(screen.getByTestId("floor-tab-bar")).toBeInTheDocument();
  });
});

// -----------------------------------------------------------------------
// RED TEST (tasks.md §4 / requirements.md R4.1, R5.5): real letter-mark
// logo asset in the desktop sidebar.
//
// requirements.md R4.1 ("Office screens SHALL provide the approved desktop
// sidebar using White or Cream White background, Deep Navy (#0F172A) active
// text, Slate (#64748B) inactive text, Vibrant Blue (#2563EB) active
// indicator, and real letter-mark logo asset (no diagonal-cut motif)."),
// tasks.md §4 ("Implement desktop sidebar using ... and real letter-mark
// logo asset (no diagonal cut).").
//
// Branding now lives once in the connected full-width header. The sidebar
// begins directly below it and must not duplicate the logo or brand label.
// -----------------------------------------------------------------------
describe("ShellNavigation connected desktop frame", () => {
  it("starts below the header without duplicating header branding", () => {
    render(
      <ShellNavigation tier="office" context={officeContext} currentPath="/inventory" />,
    );

    const sidebar = screen.getByTestId("desktop-sidebar");
    expect(sidebar.className).toContain("lg:top-[76px]");
    expect(within(sidebar).queryByRole("img", { name: /dyna-serv wims/i })).not.toBeInTheDocument();
    expect(within(sidebar).queryByText("Dyna-Serv WIMS")).not.toBeInTheDocument();
  });

  it("renders floating portal tooltip on hover in collapsed mini sidebar mode", async () => {
    render(
      <ShellNavigation
        tier="office"
        context={officeContext}
        currentPath="/inventory"
        desktopOpen={false}
      />,
    );

    const inventoryLink = screen.getByTestId("nav-entry-inventory");
    // Initially tooltip is not visible
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    // Hover
    fireEvent.mouseEnter(inventoryLink);
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toBeInTheDocument();
    expect(within(tooltip).getByText("Master Inventory")).toBeInTheDocument();

    // Unhover
    fireEvent.mouseLeave(inventoryLink);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});

