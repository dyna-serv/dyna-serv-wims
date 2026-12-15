import { describe, expect, it } from "vitest";
import { getDashboardQuickLinks } from "@/lib/dashboard/quick-links";

describe("dashboard quick links", () => {
  it.each([
    ["receiving.view", "/receiving"],
    ["fifo_override.approve", "/approvals"],
    ["reporting.read", "/reports"],
    ["reporting.financial_read", "/reports"],
  ])("shows %s's authorized destination", (capability, href) => {
    const links = getDashboardQuickLinks([capability]);
    expect(links.map((link) => link.href)).toEqual([href]);
    expect(links[0]?.label.trim()).toBeTruthy();
  });

  it("uses the read gate for inventory and outgoing", () => {
    expect(getDashboardQuickLinks(["pick_list.read"]).map((link) => link.href).sort())
      .toEqual(["/inventory", "/outgoing"]);
    expect(getDashboardQuickLinks(["pick_list.execute"])).toEqual([]);
  });

  it("does not grant workflow links from reporting access", () => {
    expect(getDashboardQuickLinks(["reporting.read"]).map((link) => link.href))
      .toEqual(["/reports"]);
  });

  it("includes each authorized destination once", () => {
    const links = getDashboardQuickLinks([
      "receiving.view", "pick_list.read", "pick_list.execute", "fifo_override.approve",
      "reporting.read", "reporting.financial_read", "receiving.view",
    ]);
    expect(links.map((link) => link.href).sort()).toEqual([
      "/approvals", "/inventory", "/outgoing", "/receiving", "/reports",
    ]);
  });

  it("ignores missing, unrelated and unrecognized capabilities", () => {
    expect(getDashboardQuickLinks([])).toEqual([]);
    expect(getDashboardQuickLinks(["receiving.confirm", "inspection.perform", "admin", "*"])).toEqual([]);
  });
});
