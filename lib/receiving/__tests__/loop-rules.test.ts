// Unit tests for the pure receiving-line-loop rules (lib/receiving/loop-rules.ts).
// Written from the specs, not from the implementation:
//   R-PL-2  Pallet ID format DSGC-PLT-YYYYMMDD-NNNNNN
//   R-SP-11 child counts + parent remainder must equal the parent count
//   R-SP-10 / R-LG-2 lot number and whole-number carton count entry rules
//   R-PP-7  capacity is checked against ONE pallet's CBM: cartons x SPQ x unit CBM
import { describe, expect, it } from "vitest";
import {
  MAX_SPLIT_CHILDREN,
  PALLET_ID_PATTERN,
  cleanLotNumber,
  fitsCapacity,
  isWholePositive,
  normalisePalletId,
  palletCbm,
  planSplit,
} from "../loop-rules";

describe("PALLET_ID_PATTERN (R-PL-2)", () => {
  it.each([
    "DSGC-PLT-20261210-000001", "DSGC-PLT-20260101-999999",
    "DSGC-PLT-20000101-000001", "DSGC-PLT-20991231-000001", // year bounds 2000 and 2099
    "DSGC-PLT-20260131-000001", // day 31 is allowed by the pattern (calendar-shape check only)
  ])("accepts %s", (id) => {
    expect(PALLET_ID_PATTERN.test(id)).toBe(true);
  });
  it.each([
    "",
    "PLT-20261210-000001",
    "DSGC-CTN-20261210-000001", // carton prefix is not a pallet ID
    "DSGC-PLT-2026121-000001", // 7-digit date
    "DSGC-PLT-202612100-000001", // 9-digit date
    "DSGC-PLT-20261210-00001", // 5-digit sequence
    "DSGC-PLT-20261210-0000001", // 7-digit sequence
    "DSGC-PLT-20261210-00000A",
    " DSGC-PLT-20261210-000001", // pattern is applied after normalisation, so raw whitespace fails
    "DSGC-PLT-20261210-000001\n", // trailing newline must not slip through
    "dsgc-plt-20261210-000001", // lowercase fails raw; normalisePalletId upper-cases first
    "DSGC-PLT-20261210-000001-X",
    "DSGC-PLT-19991231-000001", // year below 2000
    "DSGC-PLT-21000101-000001", // year above 2099
    "DSGC-PLT-20260001-000001", // month 00
    "DSGC-PLT-20261301-000001", // month 13
    "DSGC-PLT-20260100-000001", // day 00
    "DSGC-PLT-20260132-000001", // day 32
    "DSGC-PLT-20260199-000001", // day 99
    "DSGC-PLT-20269999-000001",
  ])("rejects %j", (id) => {
    expect(PALLET_ID_PATTERN.test(id)).toBe(false);
  });
});

describe("normalisePalletId", () => {
  it("trims and upper-cases so a hand-typed or scanner-lowercased id still matches", () => {
    expect(normalisePalletId("  dsgc-plt-20261210-000001 ")).toBe("DSGC-PLT-20261210-000001");
    expect(PALLET_ID_PATTERN.test(normalisePalletId("dsgc-plt-20261210-000001"))).toBe(true);
  });
  it("trims every kind of surrounding whitespace, including NBSP, tabs and newlines (same as the pallets unique index)", () => {
    for (const pad of ["\u00a0", "\t", "\n", "\r\n", " \u00a0 ", "\u2003"]) {
      expect(normalisePalletId(`${pad}dsgc-plt-20261210-000001${pad}`), JSON.stringify(pad)).toBe("DSGC-PLT-20261210-000001");
    }
  });
  it("does not remove inner whitespace", () => {
    expect(normalisePalletId("dsgc plt")).toBe("DSGC PLT");
  });
  it("a whitespace-only value normalises to an empty string", () => {
    expect(normalisePalletId(" \u00a0\t ")).toBe("");
  });
});

describe("isWholePositive (R-SP-10 count entry)", () => {
  it.each([1, 2, 500, Number.MAX_SAFE_INTEGER])("accepts %s", (n) => expect(isWholePositive(n)).toBe(true));
  it.each([0, -1, 1.5, NaN, Infinity, -Infinity, "3", null, undefined, {}, [], true])("rejects %j", (n) =>
    expect(isWholePositive(n)).toBe(false),
  );
});

describe("cleanLotNumber (R-LG-2)", () => {
  it("trims surrounding spaces", () => expect(cleanLotNumber("  LOT-1  ")).toBe("LOT-1"));
  it("accepts exactly 100 characters", () => expect(cleanLotNumber("x".repeat(100))).toBe("x".repeat(100)));
  it("rejects 101 characters", () => expect(cleanLotNumber("x".repeat(101))).toBeNull());
  it("measures the length after trimming", () => expect(cleanLotNumber(` ${"x".repeat(100)} `)).toBe("x".repeat(100)));
  it.each(["", "   ", "\t\n"])("rejects blank %j", (v) => expect(cleanLotNumber(v)).toBeNull());
  it.each([null, undefined, 5, {}, []])("rejects non-string %j", (v) => expect(cleanLotNumber(v)).toBeNull());
});

describe("planSplit (R-SP-11)", () => {
  it("accepts children + remainder equal to the parent", () => {
    expect(planSplit(10, [3, 2], 5)).toEqual({ ok: true, childCounts: [3, 2], remainder: 5 });
  });
  it("accepts the smallest split: one child of 1 and a remainder of 1 from a parent of 2", () => {
    expect(planSplit(2, [1], 1)).toEqual({ ok: true, childCounts: [1], remainder: 1 });
  });
  it("reports a signed positive difference when the counts are too high", () => {
    expect(planSplit(10, [3, 3], 5)).toEqual({ ok: false, code: "split_count_mismatch", difference: 1 });
  });
  it("reports a signed negative difference when the counts are too low", () => {
    expect(planSplit(10, [3, 2], 4)).toEqual({ ok: false, code: "split_count_mismatch", difference: -1 });
  });
  it("does not allow the parent to keep zero cartons", () => {
    expect(planSplit(5, [5], 0)).toEqual({ ok: false, code: "split_invalid" });
  });
  it("requires at least one child", () => {
    expect(planSplit(5, [], 5)).toEqual({ ok: false, code: "split_invalid" });
  });
  it.each([
    ["zero child", [0, 2], 3],
    ["negative child", [-1, 3], 3],
    ["fractional child", [1.5, 1.5], 2],
    ["string child", ["2", 2], 1],
    ["NaN child", [NaN], 4],
    ["fractional remainder", [2], 2.5],
    ["negative remainder", [6], -1],
  ])("rejects %s as split_invalid (before any sum comparison)", (_n, children, remainder) => {
    expect(planSplit(5, children as unknown[], remainder)).toEqual({ ok: false, code: "split_invalid" });
  });
  it(`allows up to ${MAX_SPLIT_CHILDREN} children and rejects more`, () => {
    const ok = Array.from({ length: MAX_SPLIT_CHILDREN }, () => 1);
    expect(planSplit(MAX_SPLIT_CHILDREN + 1, ok, 1).ok).toBe(true);
    const tooMany = Array.from({ length: MAX_SPLIT_CHILDREN + 1 }, () => 1);
    expect(planSplit(MAX_SPLIT_CHILDREN + 2, tooMany, 1)).toEqual({ ok: false, code: "split_invalid" });
  });
});

describe("palletCbm / fitsCapacity (R-PP-7)", () => {
  it("is cartons x SPQ x unit CBM", () => {
    expect(palletCbm(4, 10, 0.02)).toBeCloseTo(0.08, 10);
    expect(palletCbm(1, 1, 1)).toBe(1);
  });
  it("treats a null capacity as unlimited", () => expect(fitsCapacity(1e9, null)).toBe(true));
  it("accepts a pallet exactly at capacity", () => expect(fitsCapacity(0.5, 0.5)).toBe(true));
  it("rejects a pallet over capacity", () => expect(fitsCapacity(0.5001, 0.5)).toBe(false));
  it("tolerates floating-point noise only", () => {
    expect(fitsCapacity(0.1 + 0.2, 0.3)).toBe(true);
    expect(fitsCapacity(0.31, 0.3)).toBe(false);
  });
  it("accepts an empty-capacity position only for a zero-volume pallet", () => {
    expect(fitsCapacity(0, 0)).toBe(true);
    expect(fitsCapacity(0.01, 0)).toBe(false);
  });
});
