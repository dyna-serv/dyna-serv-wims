import { DOCUMENT_FONT_FAMILY, DOCUMENT_FONT_SIZE } from "@/lib/documents/document-contract";

type DocumentPrintStylesProps = {
  orientation?: "portrait" | "landscape";
};

/** Shared typography, density, and pagination contract for official documents. */
export function DocumentPrintStyles({ orientation = "portrait" }: DocumentPrintStylesProps) {
  return (
    <style data-document-print-styles dangerouslySetInnerHTML={{
      __html: `
        [data-document-root],
        [data-document-root] * {
          font-family: ${DOCUMENT_FONT_FAMILY} !important;
        }
        [data-document-root] {
          width: 100%;
          max-width: none;
          background: #ffffff;
          color: #121a29;
          font-size: ${DOCUMENT_FONT_SIZE}pt !important;
          line-height: 13pt !important;
          border: 0 !important;
          border-radius: 0 !important;
          box-shadow: none !important;
        }
        [data-document-root] * {
          font-size: ${DOCUMENT_FONT_SIZE}pt !important;
          line-height: 13pt !important;
          letter-spacing: normal !important;
        }
        [data-document-root] :where(h1, h2) {
          font-size: ${DOCUMENT_FONT_SIZE}pt !important;
          line-height: 13pt !important;
          font-weight: 700 !important;
        }
        [data-document-root] table {
          width: 100% !important;
          min-width: 0 !important;
          table-layout: auto !important;
          border-collapse: collapse !important;
          font-size: ${DOCUMENT_FONT_SIZE}pt !important;
        }
        [data-document-root] :is(th, td) {
          padding: 4pt !important;
          font-size: ${DOCUMENT_FONT_SIZE}pt !important;
          line-height: 13pt !important;
          vertical-align: top !important;
          white-space: normal !important;
          overflow-wrap: anywhere !important;
          word-break: normal !important;
        }
        [data-document-root] [data-document-compact-no-wrap] {
          font-size: ${DOCUMENT_FONT_SIZE}pt !important;
          white-space: nowrap !important;
          overflow-wrap: normal !important;
          word-break: keep-all !important;
        }
        [data-document-root] th {
          font-weight: 600 !important;
        }
        [data-document-root] :is(h1, h2, h3, h4, h5, h6) {
          color: #121a29 !important;
        }
        [data-document-root] :is(th, thead) {
          background-color: #ebf2fa !important;
          color: #121a29 !important;
        }
        [data-document-root] :is(td, th) {
          border-color: #bfcce0 !important;
        }
        [data-document-root] :is(small, caption, [data-document-muted]) {
          color: #637594 !important;
        }
        [data-document-root] :is(div, section)[class*="rounded-"][class*="bg-"] {
          border-color: transparent !important;
          border-radius: 0 !important;
          background-color: transparent !important;
          box-shadow: none !important;
        }
        [data-document-root] [class*="shadow-"] {
          box-shadow: none !important;
        }
        [data-document-root] :is(.rounded-sm, .rounded, .rounded-md, .rounded-lg, .rounded-xl, .rounded-2xl, .rounded-3xl, .rounded-full) {
          border-radius: 0 !important;
        }
        @page {
          size: ${orientation};
          margin: 8mm;
        }
        @media print {
          [data-testid="desktop-sidebar"],
          [data-testid="floor-tab-bar"],
          nav[aria-label="Breadcrumb"],
          .print-hide,
          .print-hidden,
          .no-print {
            display: none !important;
            visibility: hidden !important;
          }
          html,
          body {
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #121a29 !important;
            font-family: ${DOCUMENT_FONT_FAMILY} !important;
            font-size: ${DOCUMENT_FONT_SIZE}pt !important;
            line-height: 13pt !important;
          }
          *,
          *::before,
          *::after {
            box-sizing: border-box !important;
          }
          main,
          [data-document-root] {
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
          }
          [data-document-root] table {
            page-break-inside: auto !important;
            break-inside: auto !important;
          }
          [data-document-root] thead {
            display: table-header-group !important;
          }
          /* Totals must stay at the end; repeating them on every page is misleading. */
          [data-document-root] tfoot {
            display: table-row-group !important;
          }
          [data-document-root] tbody tr,
          .print-avoid-break {
            break-inside: avoid-page !important;
            page-break-inside: avoid !important;
          }
          .print-page-break {
            break-before: page !important;
            page-break-before: always !important;
          }
          [data-document-root] .truncate {
            overflow: visible !important;
            text-overflow: clip !important;
            white-space: normal !important;
          }
        }
      `,
    }} />
  );
}
