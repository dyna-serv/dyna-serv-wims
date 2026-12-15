import { describe, expect, it, vi } from "vitest";
import { productivitySource } from "@/lib/dashboard/productivity";

describe("daily productivity acceptance 1–2 — source states", () => {
  it("does not load a forbidden source", async () => {
    const load = vi.fn(async () => ["private"]);
    expect(await productivitySource(false, load, (rows) => rows.length === 0))
      .toEqual({ state: "forbidden", data: null });
    expect(load).not.toHaveBeenCalled();
  });

  it("distinguishes empty, loaded and unavailable results", async () => {
    expect(await productivitySource(true, async () => [], (rows) => rows.length === 0))
      .toEqual({ state: "empty", data: [] });
    expect(await productivitySource(true, async () => ["record"], (rows) => rows.length === 0))
      .toEqual({ state: "ready", data: ["record"] });
    expect(await productivitySource(true, async () => { throw new Error("database unavailable"); }, () => false))
      .toEqual({ state: "unavailable", data: null });
  });
});
