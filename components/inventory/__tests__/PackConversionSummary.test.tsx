import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PackConversionSummary } from "../PackConversionSummary";

describe("PackConversionSummary", () => {
  it("renders the full pack-to-base-unit calculation before commitment", () => {
    const html = renderToStaticMarkup(<PackConversionSummary packCount={3} spq={12} />);
    expect(html).toContain("role=\"status\"");
    expect(html).toContain("aria-live=\"polite\"");
    expect(html).toContain("3 packs × 12 base units = 36 base units.");
  });

  it("explains the conversion when no pack count has been entered", () => {
    const html = renderToStaticMarkup(<PackConversionSummary packCount={null} spq={12} />);
    expect(html).toContain("Enter a whole pack count. One pack contains 12 base units.");
  });
});
