# Requirements amendment — inline CIPL draft fill

Status: Approved

## Scope

Restore direct CIPL upload into the New WRR draft. Upload and successful parse
populate the visible header fields and line cards immediately, then show
unmapped item identity inline for resolution.

## Requirements

1. Excel, CSV, and PDF CIPL upload SHALL parse directly into the existing New
   WRR draft without an import review modal or separate Apply step.
2. Detected CIPL header references and line values SHALL populate their
   corresponding WRR fields as soon as parsing succeeds.
3. Item identity SHALL be auto-selected only for a unique, high-confidence
   item-code match. Unmatched or ambiguous source codes SHALL remain visible
   in the line item code field and SHALL be marked Unmapped.
4. The existing line-card Select Existing Item and Add to Master Data actions
   SHALL resolve an unmapped line without losing extracted line values.
5. Parsing warnings and errors SHALL appear in the upload section, and the
   existing parsed-lines summary SHALL report the unmapped count and link to
   each corresponding line.
6. Upload SHALL populate only a reviewable WRR draft. It SHALL NOT create a
   WRR, receive inventory, or commit stock.
7. The source CIPL object path SHALL remain attached to the WRR on successful
   upload when storage is available.

## Approval

- Product Owner: User, explicit request to restore direct inline CIPL fill, 2026-12-23.
- Technical/design approver: System, after reviewing parser, WRR draft, and unmapped-line contracts, 2026-12-23.
