# Uniform 11 pt Document Output — Design

Status: Approved
Updated: 2026-12-20

## Shared rendering contract

`lib/documents/document-contract.ts` is the source for the shared Helvetica
family and 11 pt size. `lib/documents/pdf-theme.ts` owns A4 dimensions, an
8 mm margin, the document color roles, and the same 11 pt value for caption,
table, body, section, and title text. Text hierarchy uses font weight and
color only. Standard PDF regular/bold Helvetica maps to the corresponding
HTML Helvetica/Arial stack.

The shared HTML stylesheet applies the same type size and line height to all
document descendants. Table cells use the same 4 pt padding, line height,
header fill, ink, muted text, and grid colors as PDF templates. Table widths
fill the available page width; explicit column widths are used for dense
tables. Long values wrap at word boundaries and, where a token itself is too
long, at character boundaries.

## Page and content behavior

Operational documents with wide tables use A4 landscape. Compact summaries
use A4 portrait only when all columns remain readable. Long documents paginate
at row boundaries. Continued pages repeat table headers and carry document
identity/reference. Totals, signatures, and final notes appear after all
detail rows. A row that is taller than the printable body may continue within
that row only when the renderer can preserve every value and identify the
continued content; otherwise generation returns a safe failure requiring
operator review. It never clips or silently drops data.

Browser HTML previews and downloaded PDFs use matching paper orientation,
8 mm page margins, typography, colors, column order, spacing, and wrapping.
The HTML preview may include accessible toolbar controls outside the document
root; those controls are not part of the paper output. A download target must
be a PDF endpoint or stored PDF artifact, never a Next.js HTML route.

## Scope map

- Spec `04`: shared theme, render helpers, PDF response headers, and artifact
  transport.
- Spec `07`: WRR and inbound turnover receipt fields/content.
- Spec `10`: pick-list and acknowledgement-receipt fields, snapshots, and
  document archive actions.
- Spec `12`: four VMI billing document contents and schedule pagination.
- Spec `16`: dashboard inventory and report PDF contents and pagination.

All existing document field, pricing, snapshot, scope, retention, and reprint
contracts remain authoritative. This amendment changes presentation and
download encoding only.

## Review record

Apple HIG Typography, Layout, and Accessibility were reviewed on 2026-12-20.
Relevant principles were translated to readable 11 pt text, consistent
alignment/spacing, visible contrast, and complete wrapped content. The
`unslop` review found no need to replace the established Dyna-Serv identity;
it directs this change toward measured spacing, quiet ink surfaces, and
consistent table hierarchy.

Product Owner approval: Explicit selection in conversation, 2026-12-20.
Second specification approval: System standing sign-off after design
reconciliation and independent spec review, 2026-12-20.
