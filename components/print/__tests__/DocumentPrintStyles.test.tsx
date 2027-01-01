import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DocumentPrintStyles } from "../DocumentPrintStyles";
import { DOCUMENT_FONT_SIZE } from "@/lib/documents/document-contract";

describe("DocumentPrintStyles", () => {
  it("keeps compact no-wrap document cells at the shared document font size", () => {
    const markup = renderToStaticMarkup(<DocumentPrintStyles orientation="landscape" />);

    expect(markup).toContain(`[data-document-root] [data-document-compact-no-wrap]`);
    expect(markup).toContain(`font-size: ${DOCUMENT_FONT_SIZE}pt !important;`);
    expect(markup).not.toContain("font-size: 7pt !important;");
  });
});
