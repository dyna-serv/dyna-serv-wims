# Data Management design and CRUD audit

## Scope and references

Source review of the Data Management hub, organization, material and location lists, detail pages, create/edit forms, material import, location generation and export. The Warehouse Layout map is included as a navigation and data-consistency dependency.

- Approved workflow contracts in [Spec 06](../specs/06-party-and-item-enrollment/requirements.md) and [Spec 28](../specs/28-dynamic-warehouse-locations/requirements.md).
- [Steering UI/UX plan](../specs/00-steering/ui-ux-design-plan.md), [design-system audit](../specs/00-steering/design-system-audit-report-2026-12-03.md), [proposal](../specs/00-steering/design-system-proposal-2026-12-03.md), and [remediation plan](../specs/00-steering/design-system-audit-remediation-plan.md).
- [Brand alignment](../specs/00-steering/brand-alignment-audit-2026-12-03.md) provides the proposed palette and typography direction. The proposal and remediation plan retain their documented approval status.
- Apple Human Interface Guidelines on [design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles/), [entering data](https://developer.apple.com/design/human-interface-guidelines/entering-data), [feedback](https://developer.apple.com/design/human-interface-guidelines/feedback), and [accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility/).

The approved workflow rules take precedence. Apple guidance informs clear hierarchy, predictable controls, timely validation, accessible feedback and recovery. This review uses the existing WIMS visual language and responsive office layout.

## Screen review

| Screen | Changes and checks |
|---|---|
| Data Management hub | Navigation links announce the current section. Search queries the directory on the server. Organization and material pages expose previous/next navigation and totals. Access messages provide a safe return path. |
| Organization list | Directory actions have larger targets. Export of loaded rows is labelled separately from the full server export. |
| Organization create/edit | Business roles and operational relationships stay synchronized. Customer classification is required. Shared alert, linked field errors and pending skeleton provide feedback. Entered values remain on failed submission. |
| Organization detail | Relationship read failures surface as unavailable data. Edit opens the organization form. Contact and deactivation remain separate actions. |
| Material list | Larger actions and clear loaded-row export scope. Search and pagination cover the full directory through the hub. |
| Material create/edit | Shared validation and pending feedback, retained input and larger form controls. Clearing optional fields persists. Category selectors read reference data. Inline category writes were removed to respect Spec 17 ownership. |
| Material detail | Existing detail and deactivation flow retained. Confirm keyboard and mobile behavior in signed-in review. |
| Material import | Shared pending and error feedback, confirmed result alert and visible warnings. |
| Location list and map | Larger list actions. Map and list continue to use saved layout data. Layout editing remains governed by Spec 28. |
| Location create/edit | Zone determines whether rack and capacity inputs apply. Location type remains independently selectable. Shared feedback and a snapshot version check protect edits. |
| Location detail | Inventory and ledger links identify the current view. Capacity and status remain labelled. |
| Location generation | Shared validation and pending feedback. Results identify created and skipped records. |
| Export | Server export validates the section, includes active organization relationships and escapes spreadsheet formula prefixes. |

## Data integrity

Organization details, business roles, classifications and relationships are reconciled in one authorized transaction. Unchanged relationship rows retain their identifiers. Organization and material updates advance their version timestamps and lock the current row during conflict checks. Location edits compare a snapshot of editable fields while holding a row lock. Failed writes roll back the transaction.

The protected database pool now uses the same connection normalization and SSL configuration as the read client. The screenshot alone does not establish the original server exception.

## Verification and remaining review

Targeted action and enrollment tests cover validation, conflict handling, rollback and optional-field clearing. TypeScript and targeted lint are checked separately.

Signed-in visual verification remains necessary at mobile and desktop sizes, in light and dark appearance, with keyboard navigation and a screen reader. The map editor, detail views, import and export also need end-to-end verification against a disposable environment. No hosted data changes or deployment were performed.
