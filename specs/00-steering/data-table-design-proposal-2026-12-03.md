# Data Table and Responsive Grid Proposal — 2026-12-03

**Status:** Approved 2026-12-13; the Product Owner collectively conveyed the second approver sign-off
**Scope:** Shared data tables and responsive record lists across Dyna-Serv WIMS
**Relationship:** Addendum to [Design System Proposal](design-system-proposal-2026-12-03.md). All application changes remain gated by approval and owning feature tasks.

## 1. Audit notes and limits

The source scan found an existing reusable `components/tables/DataTable.tsx` (TanStack-backed) and table primitives, but the runtime also contains many independent native tables, one-off table styles, route-specific mobile presentations, and shared pagination. Therefore the proposal is to evolve/reuse the existing architecture, not create a competing table system. Native semantic HTML remains the default. Use ARIA grid semantics only for spreadsheet-like keyboard navigation or cell editing.

The pasted request refers to two design reference videos, but no video attachments or links were available with the text. Impeccable is not available in this environment. The proposal below is based on the written requirements and current repo source; visual comparison against those videos remains outstanding if the user provides them.

The source inventory below comes from searching table markup and table component usage across 78 files. Some matches are print/document templates, chart accessibility tables, layout maps, or table infrastructure rather than interactive record tables; these retain their distinct purpose and are not automatically migrated to the interactive table component. Source presence is not verification of runtime behavior.

## 2. Shared architecture

Extend `components/tables/DataTable.tsx` and its existing table exports with shared composition and column/cell helpers. Exact names can follow current conventions during approved implementation; avoid creating a second parallel API solely to match a list of names.

| Shared capability | Proposed behavior |
|---|---|
| Table, head, body, row, cell, column header | Native `<table>` semantics for ordinary data, with captions/names, `scope`, header relationships, and optional row header |
| Toolbar, search, filters, sort | Compose existing shared inputs, filters, buttons and menus; expose active-filter count and clear actions; retain focus as results update |
| Numeric/date/identity/status cells | Shared formatters and alignment; status uses shared `StatusBadge`; missing value is distinct from zero/loading/restricted |
| Selection and bulk actions | Only where workflow supports them; label each row checkbox with record identity; distinguish page selection from all matching records |
| Row actions | Shared menu using existing menu/button/tooltip primitives; visible on keyboard focus, persistent/discoverable on touch, permission-aware |
| Expandable row/details sheet | Preserve search/filter/sort/selection and return focus to the invoking row; use for secondary detail when it fits the workflow |
| Pagination | Reuse shared pagination behavior, but align density, target size, result announcements and URL behavior |
| Density/column management | Add only to tables where user value justifies preference controls; never hide essential identity without recovery |
| Loading/empty/error | Shared table states; every visible loading state is a content-shaped skeleton under the user's global requirement |
| Responsive row | Per-table priority metadata; compact stacked row only where it supports the task; otherwise accessible horizontal scroll |

Do not duplicate buttons, inputs, checkboxes, tooltips, badges, dialogs, or state components for tables. Do not introduce client-side operations that bypass existing server authorization or change business behavior.

## 3. Proposed centralized table tokens

Tokens should be CSS custom properties or the repo's established semantic token mechanism; table implementations should not hardcode visual values. These are proposed starting values, subject to review against real content and the approved floor constraints. Use the company palette mapped in the [Brand Alignment Audit](brand-alignment-audit-2026-12-03.md): `#0A2FAE` primary blue, `#071A63` navy, `#D40007` brand red, `#33414F` ink, `#5A6787` supporting text, `#F3F6FE` canvas, white surface, and `#DDE4F7` border. Do not add the earlier proposed violet accent.

| Token group | Proposal |
|---|---|
| Header height | 44px office default; content may grow for wrapping/zoom |
| Row density | Compact 40px, default 48px, comfortable 56px; auto height when content/zoom requires |
| Mobile stacked row | 72px minimum; grows naturally |
| Cell padding | Compact 8px horizontal / 8px vertical; default 12px / 12px; comfortable 16px / 16px |
| Header typography | Inter 14px / 20px, semibold; floor-operational table labels >=16px |
| Cell typography | Inter 14px / 20px office default; floor-visible content >=16px |
| Numeric cells | Tabular numerals, right-aligned; never truncate meaningful values |
| Surfaces | Canonical semantic surface, text, border, selected, focus and hover tokens from parent design proposal |
| Separators | Thin horizontal divider; vertical dividers only when needed to track dense data |
| Table radius | Use the shared card/radius tokens; do not invent table-only decorative framing |
| Checkbox/action target | Minimum 44px office, 56px when used in a floor task; glyph may be smaller inside target |
| Sort indicator | Shared icon dimension and spacing; active direction also conveyed accessibly |
| Sticky layer | Centralized table sticky-header/identity/action layer tokens; must not cover focus |
| Pagination | Minimum 44px office; 56px in floor context |
| Responsive spacing | Shared toolbar and stacked-row gaps, scaled by container width |
| Motion | Inherit global motion tokens; no row entrance animation; reduced motion honored |
| Skeleton | Match density and final cell geometry; surface-aware; visible when motion is disabled |

Do not make 40px compact rows into 40px interaction targets. A table may compact passive row spacing, but controls retain the context-appropriate touch target and rows may grow. Preference persistence is optional and should be added only where density choice is useful, without storage or workflow changes beyond its approved scope.

## 4. Alignment and value rules

- Names, descriptions, identifiers and other text align left. Quantities, prices, percentages and totals align right; checkboxes center; row actions align at row end.
- Headers align to the values beneath them. Use tabular numerals for comparable figures.
- Use one locale/currency/date formatting policy per data domain, taken from existing approved product behavior. Do not invent currency, timezone, precision, or quantity conversions as part of visual cleanup.
- Show units where omission could confuse. Preserve large values and precision; allow wrapping or horizontal scroll rather than truncating important numbers.
- Missing values use explicit product language (`Not assigned`, `Not recorded`, `Not available`, `Not applicable`) where a dash is ambiguous. Never render `null`, `undefined`, `NaN`, raw objects, or technical placeholders.
- Zero is a real value, not a missing value. Restricted information, stale information, loading, and unavailable data each need distinct state treatment.
- Status uses `StatusBadge` with a readable text label and icon/shape cue, not color alone.
- Long text can truncate only when full content is reachable by keyboard, touch, and assistive technology. Tooltips cannot be the only reveal mechanism.

## 5. Responsive decision model

Every table receives its own small design record: purpose, user role, columns, priority, value alignment, default density, actions, filters/sort/selection/paging behavior, responsive pattern, states, and verification status. The priority categories below are per-table, not a universal fixed column order:

| Priority | At narrow widths |
|---|---|
| P1 | Keep identity and decision-critical values in the primary row |
| P2 | Keep supporting status/quantity/date when the task needs it |
| P3 | Move into a labeled second line or compact detail region |
| P4 | Reveal through expansion or detail sheet; do not discard |

For stacked rows, keep primary identity left and the primary numeric value in a stable right-aligned slot. Label values when the desktop header is no longer visible (for example, `Available: 12 boxes`). Secondary data stays reachable in an inline disclosure/detail sheet without losing the user's place.

Choose the pattern based on task:

1. **Scrollable semantic table:** wide ledgers and comparisons where users need side-by-side values. Keep a clear scroll cue and preserve header/row alignment.
2. **Stacked semantic list:** records with a clear identity/value/status hierarchy and limited side-by-side comparison needs.
3. **Expandable row or details sheet:** secondary metadata that should be inspected without leaving the list.
4. **Interactive grid:** only where cell editing/spreadsheet navigation is a real requirement.

Prefer container queries for table-in-card, side panel, drawer, split view, and sidebar changes where supported. A ~700px container is only a test candidate; each table's minimum useful widths determine its breakpoint. Do not swap/remount layouts in a way that drops search, filters, sort, page, selection, expanded details, or keyboard focus. Avoid rendering duplicate desktop/mobile copies to assistive technology at once.

Sticky headers/identity/action columns are opt-in per table. They need opaque backgrounds, consistent layer tokens, zoom review, horizontal/vertical scroll review, and focus visibility. If sticky behavior risks overlap or focus occlusion, use non-sticky scroll instead.

## 6. Accessible interactions

- Sorting uses a keyboard-operable button in the header, `aria-sort` on the active header, a direction indicator plus accessible state, and an appropriate concise announcement after a meaningful change. Preserve focus. Multi-sort order must be announced if supported.
- Search/filter controls have labels; active filters and result count are discoverable; users can clear individual filters or all filters. Avoid announcing each keystroke; announce settled result changes.
- Selection checkbox names identify the record. State clearly whether selection applies to the page or all matching results. Bulk action names describe the outcome and use existing confirmation requirements for destructive actions.
- Pagination has understandable labels/current-page semantics, keyboard support, disabled state, live result range (e.g. `Showing 1–25 of 248 items`) and a logical focus result when the page changes or becomes unavailable.
- Row actions can be reached by keyboard without hover, remain discoverable on touch, and only expose actions allowed by the existing role and workflow.
- Expand/collapse controls announce state and keep a clear focus path. Closing a sheet/menu/dialog restores focus to its launcher.
- Column resize/reorder/pin/show/hide must have keyboard alternatives if implemented. Do not require drag. Keep essential identity columns recoverable.
- Semantic table is default. Use grid semantics only for a complete, tested grid interaction model (arrow navigation, Home/End, edit/commit/cancel, indices, selection and focus rules).

Target WCAG 2.2 AA as the review baseline, while preserving the steering plan's higher floor readability direction. Automated checks plus manual keyboard and assistive technology review are required; neither alone proves conformance.

## 7. Table state model

| State | Table presentation and user path |
|---|---|
| Initial loading | Skeleton header/toolbar/rows match eventual geometry; `aria-busy` plus one concise status announcement |
| Refresh/background update | Keep confirmed rows when safe; skeletonize changing region; preserve all user interaction state |
| Loading more | Skeleton rows in continuation area; preserve focus and existing data |
| First-use/empty dataset | Clear explanation and only an action the user's role may perform |
| No search matches | `No matches found` with clear-search path |
| No filter matches | Explain filters exclude results, provide clear filters |
| Partial/stale data | Label what is incomplete or stale and provide allowed retry/refresh action |
| Offline/connection failure | Explain affected capability; do not imply a save or physical action succeeded |
| Restricted/read-only | Explain access state without revealing protected data; omit unavailable actions |
| Row operation pending | Skeleton in affected result region, stable row geometry, prevent duplicate operation |
| Row operation failed | Preserve row and entered context; explain recovery |
| Row operation succeeded | Update only after confirmation; summarize confirmed change and next step |
| Partial bulk result | State updated and failed counts/items as permitted, with next action; no raw server response |
| Concurrent change | Reconcile with authoritative state; explain conflict and safe next action |
| End of results | Keep stable table frame and indicate no more results |

Adapt all copy/actions to the actual workflow and `error-message-writing-guide.md`. Examples in the pasted request are not automatic permission to add actions such as archive/delete or to change canonical wording.

## 8. Existing source coverage register

The review scan found these table source groups. The implementation and classification record is in the [2026-12-13 coverage matrix](data-table-coverage-matrix-2026-12-13.md). It records the interactive table families, their priority/responsive rules and explicit exceptions. Manual visual/accessibility verification remains pending.

| Area | Source families found |
|---|---|
| Existing shared table layer | `components/tables/DataTable.tsx`, `components/tables/index.ts`, `components/ui/TablePagination.tsx`, `components/ui/UrlTablePagination.tsx`, `components/ui/MobileTableEnhancer.tsx`, authenticated layout and global mobile table CSS |
| Dashboard/analytics | `components/dashboard/MasterInventoryTable.tsx`, `components/analytics/StockLevelTable.tsx`, `components/analytics/WarehouseHeatmap.tsx`; `BarChart`, `DonutChart`, and `TrendLineChart` expose screen-reader data tables |
| Inventory/inspection | `app/(authenticated)/inventory/_components/StockViewFilterableRegister.tsx`, `InspectionTab.tsx`, `StockCountTab.tsx`, `ToPickQueue.tsx`, `MultiItemPickListDraft.tsx`, `ItemDetailModal.tsx`, `OpeningStockImportModal.tsx` |
| Receiving/transfers | `app/(authenticated)/receiving/_components/WrrLedgerFilterableTable.tsx`, `CiPlImportModal.tsx`; receiving detail/receipt/pre-alert/print views; transfer detail; enrollment location map |
| Pick lists/outgoing | `app/(authenticated)/pick-lists/_components/PickListsFilterableTable.tsx`, pick-list edit/pick/print/receipt views, `outgoing/_components/OutgoingLedgerClientTable.tsx`, `LogisticsLedgerClientTable.tsx` |
| Master data/enrollment | `components/tables/ItemsEnrollmentTable.tsx`, `LocationsEnrollmentTable.tsx`, `OrganizationsEnrollmentTable.tsx`, `OrganizationLedgerTable.tsx`, `TransactionLedgerTable.tsx`, `WrrDocumentsTable.tsx`; party/location detail pages and bulk location generator |
| Approvals/documents | `app/(authenticated)/approvals/_components/ApprovalsFilterableTable.tsx`; document table components for acknowledgement receipts, CIPL, pick lists, reports, statements of account, WRRs; `DocumentsFilterableTable.tsx` |
| Billing/pricing | Contract table/detail/rules, billing overview, rate matrix/cards, monthly charges, margin ledger, VMI contract terms, VMI daily balance ledger, SOA directory/detail, charge line form and VMI permits |
| Reports | `components/reports/ReportArchiveTable.tsx`, `VmiBillingTable.tsx`, `TradingMarginSection.tsx`, `VmiAuditModal.tsx`; report consignment/capital sections and custom report preview |
| Settings/portal | `components/settings/UserManagementGrid.tsx`, `SecuritySettingsView.tsx`; portal inventory, orders, and documents table components |
| Print-only or special-purpose | WRR/receipt/pre-alert print views, SOA print tables, `PdfPreviewModal`, custom report preview, `components/analytics/*` accessible chart data tables |

### Broad source search register

The following 78 source files matched table markup or table infrastructure references. This is deliberately broader than 78 interactive data tables: for example, some files only set responsive table CSS, embed a print document, or wrap a chart's accessible data alternative. The coverage matrix classifies active record tables and documents the main print, chart, grid, gated, and unmounted exceptions; no blind migration follows from a search hit.

```text
app/globals.css
app/(authenticated)/layout.tsx
app/(authenticated)/approvals/_components/ApprovalsFilterableTable.tsx
app/(authenticated)/billing-pricing/_components/BillingOverviewTab.tsx
app/(authenticated)/billing-pricing/_components/LogisticsRateMatrixTable.tsx
app/(authenticated)/billing-pricing/_components/MonthlyChargesEditor.tsx
app/(authenticated)/billing-pricing/_components/StatementOfAccountTab.tsx
app/(authenticated)/billing-pricing/_components/TradingMarginLedgerTable.tsx
app/(authenticated)/billing-pricing/_components/TradingRateCardsTable.tsx
app/(authenticated)/billing-pricing/_components/VmiContractTermsTable.tsx
app/(authenticated)/billing-pricing/_components/VmiDailyBalanceLedgerTable.tsx
app/(authenticated)/billing-pricing/contracts/_components/ContractTableClient.tsx
app/(authenticated)/billing-pricing/contracts/[id]/_components/ContractPricingRulesTable.tsx
app/(authenticated)/billing-pricing/soa/_components/SoaDirectoryClient.tsx
app/(authenticated)/billing-pricing/soa/[id]/SoaDetailClient.tsx
app/(authenticated)/billing-pricing/vmi/periods/[periodId]/_components/ChargeLineForm.tsx
app/(authenticated)/billing-pricing/vmi/permits/[partyId]/page.tsx
app/(authenticated)/documents/_components/AcknowledgementReceiptsTable.tsx
app/(authenticated)/documents/_components/CiplDocumentsTable.tsx
app/(authenticated)/documents/_components/DocumentsFilterableTable.tsx
app/(authenticated)/documents/_components/PickListsTable.tsx
app/(authenticated)/documents/_components/ReportDocumentsTable.tsx
app/(authenticated)/documents/_components/StatementsOfAccountTable.tsx
app/(authenticated)/documents/_components/WrrDocumentsTable.tsx
app/(authenticated)/documents/page.tsx
app/(authenticated)/enrollment/_components/LocationMapView.tsx
app/(authenticated)/inventory/_components/InspectionTab.tsx
app/(authenticated)/inventory/_components/ItemDetailModal.tsx
app/(authenticated)/inventory/_components/MultiItemPickListDraft.tsx
app/(authenticated)/inventory/_components/OpeningStockImportModal.tsx
app/(authenticated)/inventory/_components/StockCountTab.tsx
app/(authenticated)/inventory/_components/StockViewFilterableRegister.tsx
app/(authenticated)/inventory/_components/ToPickQueue.tsx
app/(authenticated)/inventory/page.tsx
app/(authenticated)/master-data/locations/_components/bulk-location-generator-form.tsx
app/(authenticated)/master-data/locations/[locationId]/page.tsx
app/(authenticated)/master-data/parties/[partyId]/page.tsx
app/(authenticated)/outgoing/_components/LogisticsLedgerClientTable.tsx
app/(authenticated)/outgoing/_components/OutgoingLedgerClientTable.tsx
app/(authenticated)/pick-lists/_components/PickListsFilterableTable.tsx
app/(authenticated)/pick-lists/[pickListId]/edit/_components/EditPickListClient.tsx
app/(authenticated)/pick-lists/[pickListId]/pick/page.tsx
app/(authenticated)/pick-lists/[pickListId]/print/page.tsx
app/(authenticated)/pick-lists/[pickListId]/receipt/page.tsx
app/(authenticated)/portal/documents/_components/PortalDocumentsTables.tsx
app/(authenticated)/portal/inventory/_components/PortalInventoryTable.tsx
app/(authenticated)/portal/orders/_components/PortalOrdersTable.tsx
app/(authenticated)/receiving/_components/CiPlImportModal.tsx
app/(authenticated)/receiving/_components/WrrLedgerFilterableTable.tsx
app/(authenticated)/receiving/[wrrId]/page.tsx
app/(authenticated)/receiving/[wrrId]/pre-alert/page.tsx
app/(authenticated)/receiving/[wrrId]/print/page.tsx
app/(authenticated)/receiving/[wrrId]/receipt/page.tsx
app/(authenticated)/reports/_components/TradingCapitalSection.tsx
app/(authenticated)/reports/_components/VmiConsignmentSection.tsx
app/(authenticated)/transfers/[transferId]/page.tsx
components/analytics/BarChart.tsx
components/analytics/DonutChart.tsx
components/analytics/StockLevelTable.tsx
components/analytics/TrendLineChart.tsx
components/analytics/WarehouseHeatmap.tsx
components/dashboard/DashboardHeader.tsx
components/dashboard/MasterInventoryTable.tsx
components/dashboard/MonthlyHeatmap.tsx
components/reports/CustomReportBuilderModal.tsx
components/reports/PdfPreviewModal.tsx
components/reports/ReportArchiveTable.tsx
components/reports/ReportsHeader.tsx
components/reports/TradingMarginSection.tsx
components/reports/TemplateCardGrid.tsx
components/reports/VmiAuditModal.tsx
components/reports/VmiBillingTable.tsx
components/reports/WarehouseReportsHub.tsx
components/settings/GeneralSettingsForm.tsx
components/settings/SecuritySettingsView.tsx
components/settings/UserManagementGrid.tsx
components/tables/DataTable.tsx
components/tables/ItemsEnrollmentTable.tsx
components/tables/LocationsEnrollmentTable.tsx
components/tables/MasterInventoryTable.tsx
components/tables/OrganizationLedgerTable.tsx
components/tables/OrganizationsEnrollmentTable.tsx
components/tables/TransactionLedgerTable.tsx
components/tables/WrrDocumentsTable.tsx
components/ui/MobileTableEnhancer.tsx
components/ui/TablePagination.tsx
components/ui/UrlTablePagination.tsx
```

During approved implementation, maintain the [per-table coverage matrix](data-table-coverage-matrix-2026-12-13.md) alongside the source register. The matrix records route/surface, purpose, identity and data priorities, responsive/sticky behavior, retained workflow controls, classification, and verification status. Role and permission behavior stays in the owning feature contract; detailed cell formatting and actions remain in the corresponding column definitions. The scan indicated multiple independent table implementations, so the matrix is required before declaring consolidation done.

## 9. Visual reference and preview

The written request supplied no reference videos, so no claims are made about matching their visual details. Proposed direction in concise form:

```text
Desktop table
┌ Item / reference ─────────────┬ Status ────┬ Available ─┬ Updated ───┬ Actions ┐
│ identity stays left aligned   │ label+icon │       120  │ date       │ menu   │
├──────────────────────────────┼────────────┼────────────┼────────────┼────────┤
│ thin row divider; calm hover │ selected state visible; keyboard focus never hidden │
└──────────────────────────────┴────────────┴────────────┴────────────┴────────┘

Narrow row (only for a table whose task supports stacking)
┌ Item name + identifier ─────────── Available: 120 ┐
│ Status: Available   Location: A-01   Updated: Dec 3│
│ [Show details]                         [Actions]   │
└───────────────────────────────────────────────────┘
```

The eventual `/design-system` section should render actual shared production components with interactive density/available-width/state controls. It should not be a static mock that diverges from runtime.

## 10. Rollout and acceptance

1. Approve the architecture and proposed starting tokens.
2. Build the complete per-table coverage matrix and classify tables as standard data, interactive grid, document/print, or chart accessibility alternative.
3. Map each migration slice to owning approved feature tasks; obtain needed amendments/sign-offs before app code.
4. Consolidate reusable table behavior while preserving permissions, business logic, URLs, filtering and workflow behavior.
5. Verify at representative container widths, handheld 375/430px, tablet 768px, desktop 1280px; include zoom, long text/numbers, reduced motion, keyboard, screen reader, loading, empty/error/restricted states, and realistic data volume.
6. Update the living design-system showcase with live shared components and document supported/unsupported behaviors.

Acceptance requires all actual data tables to use the shared visual/interaction foundation or have a documented exception (such as print output or chart text alternative); all static styling to use centralized tokens; no important number truncation; missing distinct from zero; responsive information remains reachable; no hover-only actions; loading is skeleton-based; and manual accessibility review is recorded. Do not add grid features, archive/delete actions, column tools, or virtualization unless a real workflow calls for them.

## 11. Approval and implementation gate

The Product Owner approved the shared architecture, proposed density/token starting values, responsive selection rules, accessibility behaviors, and rollout on 2026-12-13. The Product Owner collectively conveyed the second approver sign-off; it was not separately named. This approval establishes the shared design direction; it does not authorize application code for a feature whose `tasks.md` lacks the required approval and sign-offs. Implementation also remains subject to the owning feature's approved tasks and the coverage matrix in §8. The two reference videos mentioned in §1 were not provided, so visual matching against them remains outstanding.
