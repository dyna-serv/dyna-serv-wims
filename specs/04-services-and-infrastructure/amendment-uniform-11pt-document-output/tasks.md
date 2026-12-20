# Uniform 11 pt Document Output — Tasks

Status: Approved
Updated: 2026-12-20

## Implementation tasks

- [ ] Set the shared PDF and HTML document contract to 11 pt for all text
  roles, with one Helvetica-family stack, shared line height, 4 pt table-cell
  padding, 8 mm page margins, and matching theme colors.
- [ ] Align WRR and inbound turnover receipt HTML previews and PDF downloads.
- [ ] Add an actual PDF download path for pick-list work orders and point
  Documents preview/download actions at PDF responses or stored PDF artifacts.
- [ ] Keep acknowledgement-receipt preview and download paths consistent with
  the generated PDF; return `application/pdf` and attachment disposition for
  downloads.
- [ ] Align VMI billing PDFs and their HTML preview/print surface to the 11 pt
  theme. Preserve all current continued-page and repeated-heading behavior.
- [ ] Align dashboard inventory and report PDFs to the 11 pt theme. Preserve
  all data and page numbering where multiple pages are produced.
- [ ] Remove obsolete per-template point sizes and CSS overrides that violate
  the shared contract. Preserve existing content and source semantics.
- [ ] Review dense and long-value samples for clipping, ellipses, omitted
  values, broken rows, and totals rendered before detail completion. Verify
  a single row taller than the printable body returns an operator-review
  failure instead of clipping or overrunning the page.
- [ ] Verify each download response is a PDF and each preview's printed page
  uses the same type, spacing, wrapping, and orientation as its PDF output.
- [ ] Record HIG topics, visual review, and any remaining renderer limitations
  in the revision log after implementation verification.

## Sign-off

- [x] Product Owner approval — Explicit selection in conversation: 11 pt,
  multiple pages allowed, 2026-12-20.
- [x] Second specification approval — System standing sign-off after design
  reconciliation and independent spec review, 2026-12-20.
- [ ] Implementation and rendering verification complete.
