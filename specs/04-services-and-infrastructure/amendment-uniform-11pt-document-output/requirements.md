# Uniform 11 pt Document Output — Requirements

Status: Approved
Updated: 2026-12-20

## Scope and ownership

This cross-cutting amendment updates the presentation and delivery contract
for WRR and inbound receipts (`07`), pick lists and acknowledgement receipts
(`10`), VMI billing documents (`12`), and dashboard/report PDFs (`16`). Spec
`04` owns the shared renderer, theme, artifact transport, and HTML/PDF parity
contract. Each source feature retains ownership of its fields, calculations,
authorization, immutable source facts, and required document content.

## Requirements

1. Every text run in an official generated PDF and its HTML preview SHALL use
   11 pt Helvetica-family type. Hierarchy SHALL use weight and color; it SHALL
   not use a different point size. Non-text marks, barcodes, and logos are not
   text runs.
2. Shared type, line height, font family, page margin, table padding, colors,
   and wrapping rules SHALL come from one document theme used by PDF and HTML
   renderers.
3. Dense operational tables SHALL use A4 landscape where their columns need
   the available width. Summary documents MAY use A4 portrait where values
   remain legible. All pages SHALL use an 8 mm margin.
4. Documents MAY span multiple pages. The renderer SHALL preserve every
   required value, wrap long cell content, repeat table headings on continued
   pages, and place totals only after the final data row. It SHALL NOT clip,
   ellipsize, omit, or shrink text to force a page fit.
5. Download actions SHALL return PDF bytes with `Content-Type:
   application/pdf` and an attachment filename ending in `.pdf`. An HTML print
   page MAY remain the interactive preview/print surface, but SHALL NOT be
   presented as a PDF download.
6. The amendment SHALL NOT change document content, source authority, pricing,
   retention, access control, correction, reprint, or signature requirements.

## Guidance reviewed

Apple Human Interface Guidelines: Typography (legibility, hierarchy, and
limiting truncation), Layout (consistent spacing, alignment, and adaptation),
and Accessibility (text contrast and legibility). These principles are
translated to accessible web previews and printable documents; no
Apple-platform conformance is claimed.

Product Owner approval: Explicit selection in conversation, 2026-12-20 — use
11 pt and allow multiple pages.
Second specification approval: System standing sign-off after design
reconciliation and independent spec review, 2026-12-20.
