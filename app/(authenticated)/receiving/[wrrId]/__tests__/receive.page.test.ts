import { beforeEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ redirect: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: navigation.redirect }));

describe("legacy Receiving route", () => {
  beforeEach(() => navigation.redirect.mockReset());

  it("routes into the approved pallet contents workflow", async () => {
    const { default: route } = await import("../receive/page");
    await route({ params: Promise.resolve({ wrrId: "wrr-123" }), searchParams: Promise.resolve({}) });
    expect(navigation.redirect).toHaveBeenCalledWith("/receiving/wrr-123/receive/pallet/new");
  });

  it("preserves scalar and repeated query parameters when routing", async () => {
    const { default: route } = await import("../receive/page");
    await route({ params: Promise.resolve({ wrrId: "wrr-123" }), searchParams: Promise.resolve({ editDraftId: "draft-1", tag: ["a", "b"] }) });
    expect(navigation.redirect).toHaveBeenCalledWith("/receiving/wrr-123/receive/pallet/new?editDraftId=draft-1&tag=a&tag=b");
  });
});
