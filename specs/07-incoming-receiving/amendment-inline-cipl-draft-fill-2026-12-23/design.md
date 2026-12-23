# Design amendment — inline CIPL draft fill

Status: Approved

## Dependencies

Depends on Specs 01, 02, 06, and 07. It uses the existing WRR and CIPL
document contracts and touches `wrr_documents`, `wrr_items`, and the current
private CIPL document storage path. It adds no database schema.

## Flow

The New WRR page hosts a compact file input in the existing Auto-Parse section.
After upload, the existing authorized parse action runs. The parsed header and
line values immediately populate the New WRR form; the importer does not open
a modal or require a second Apply action. The existing parsed-lines summary
shows import count and unmapped count, and its line links focus the matching
WRR card.

The line mapper preserves source code, customer code, description, quantity,
dates, UOM, CBM, and remarks. It uses the existing organization-filtered
catalog and `isAutomaticIdentity` contract to set a canonical item only when
there is one unique high-confidence code match. Description similarity and
ambiguous ties remain unmapped. Existing line-card controls resolve identity
and keep the imported values.

Column detection remains in the CIPL parser. When the parser returns no line
rows, the upload section explains that lines were not detected and leaves the
current draft intact. Parser warnings are shown beside the upload control.
Successful parses remain draft-only; existing WRR submit validation and
inventory transaction boundaries are unchanged.

## UI review

Use the existing Dyna-Serv visual system and WRR line cards. HIG topics
reviewed: Entering Data, Layout, Text Fields, and Feedback. Apply these as web
patterns for direct prefill, responsive field layout, readable labels, and
immediate upload feedback; do not copy platform-only controls. Local
`/ui-ux-pro-max` guidance was reviewed for responsive layout, form feedback,
keyboard operation, and accessible status announcements.

## Approval

- Product Owner: User, explicit request to restore direct inline CIPL fill, 2026-12-23.
- Technical/design approver: System, after reviewing parser, WRR draft, and unmapped-line contracts, 2026-12-23.
