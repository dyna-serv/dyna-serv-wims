import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PackConversionSummary } from "../PackConversionSummary";

describe("PackConversionSummary", () => {
  it("shows the concise base-unit quantity per box", () => {
    const html = renderToStaticMarkup(<PackConversionSummary packCount={3} spq={12} />);
    expect(html).toContain("12 base units per box.");
    expect(html).not.toContain(" × ");
  });

  it("shows the box size when no quantity has been entered", () => {
    const html = renderToStaticMarkup(<PackConversionSummary packCount={null} spq={12} />);
    expect(html).toContain("Each box contains 12 base units.");
  });
});
