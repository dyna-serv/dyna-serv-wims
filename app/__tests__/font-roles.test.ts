// Font-role enforcement for app/globals.css.
//
// Decision D1 (2026-12-10, specs/00-steering/revision-log.md) fixed the font
// roles at Inter for heading/body/label and JetBrains Mono for codes, and
// app/layout.tsx loads exactly those two families. Several component-layer
// rules in globals.css were left behind on the retired stack and carry
// `!important`, so they beat the `--font-*` theme tokens at render time.
//
// The heading rules were the damaging case: their stacks named four fonts the
// app never loads and did not list Inter at all, so every office/party
// h1–h6 fell all the way through to Arial.
//
// A token test cannot catch this. `font-heading` as a *utility* resolves to an
// Inter stack and always did; the bug lives in a later `!important` rule that
// overrides it on the element. These assertions read the stylesheet text.
//
// Node environment: reads the stylesheet; jsdom would not evaluate it anyway.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const GLOBALS = path.resolve(__dirname, "../globals.css");
const raw = readFileSync(GLOBALS, "utf8");
// Strip comments so prose naming a retired font does not trip the scan.
const css = raw.replace(/\/\*[\s\S]*?\*\//g, "");

/** Families that were retired by D1 and are not loaded by app/layout.tsx. */
const RETIRED = [
  "Glacial Indifference",
  "Etna Sans Serif",
  "DM Sans",
  "Avenir Next",
  "Epilogue",
  "Roboto Mono",
];

/**
 * Official browser-generated PDFs and the Settings template preview that
 * mirrors them are a deliberate Helvetica contract, not UI surfaces. They are
 * the one place a non-D1 family is correct, so they are held to a separate
 * assertion below rather than exempted silently.
 */
const PDF_CONTRACT_STACK = /"Helvetica Neue",\s*Helvetica,\s*Arial,\s*sans-serif/;

/** Every `font-family:` declaration in the file, with its selector. */
function fontFamilyDeclarations(): Array<{ selector: string; value: string }> {
  const out: Array<{ selector: string; value: string }> = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) {
    const selector = m[1].trim().replace(/\s+/g, " ");
    for (const d of m[2].matchAll(/font-family:\s*([^;]+);/g)) {
      out.push({ selector, value: d[1].replace(/\s+/g, " ").trim() });
    }
  }
  return out;
}

describe("app/globals.css font roles (decision D1)", () => {
  it("names no retired font family anywhere", () => {
    for (const family of RETIRED) {
      expect(css, `"${family}" is not loaded by app/layout.tsx`).not.toContain(family);
    }
  });

  it("references no undefined --font-glacial variable", () => {
    expect(css).not.toContain("--font-glacial");
  });

  it("declares every font-family through a token, except the PDF contract", () => {
    for (const { selector, value } of fontFamilyDeclarations()) {
      if (PDF_CONTRACT_STACK.test(value)) continue;
      expect(
        value,
        `${selector} sets a font-family that is not a --font-* token`,
      ).toMatch(/var\(--font-(heading|body|label|mono)\)/);
    }
  });

  it("gives office and party headings the heading token, not a bare fallback", () => {
    const headingRules = fontFamilyDeclarations().filter(({ selector }) =>
      /h1|h2|h3|h4|h5|h6/.test(selector),
    );
    expect(headingRules.length).toBeGreaterThan(0);
    for (const { selector, value } of headingRules) {
      expect(value, `${selector} must use var(--font-heading)`).toContain(
        "var(--font-heading)",
      );
    }
  });

  it("keeps Helvetica for generated PDFs and the template preview", () => {
    const pdfRules = fontFamilyDeclarations().filter(({ value }) =>
      PDF_CONTRACT_STACK.test(value),
    );
    // One for the @media print block, one for [data-pdf-template-preview].
    expect(pdfRules.length).toBe(2);
    expect(css).toContain("[data-pdf-template-preview]");
  });

  it("keeps the document base size on the preview sheet without forcing it on every child", () => {
    const previewRoot = css.match(/\[data-pdf-template-preview\]\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(previewRoot).toMatch(/font-size:\s*11pt/);
    expect(css).not.toMatch(/\[data-pdf-template-preview\]\s*\*\s*\{[^}]*font-size\s*:/s);
  });

  it("still declares the four font-role tokens in @theme", () => {
    for (const role of ["heading", "body", "label", "mono"]) {
      expect(css).toMatch(new RegExp(`--font-${role}:`));
    }
  });
});
