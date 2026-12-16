# Search and dropdown autosuggest audit — 2026-12-16

## Scope and evidence

Read-only inventory across `app/` and `components/`, reviewed against approved
Specs 05, 06–18, 20–30, the steering UI plan and user-message guide. Three
parallel repo agents audited search controls, dropdowns, and reusable component
patterns. The initial source scan found approximately **25 explicit search controls**
and **141 native `<select>` elements across 58 files**. The full call-site sweep
and shared-control migration is complete. A final scan finds only the two
month/year selectors inside `components/ui/DatePickerField.tsx`; all value
selectors use searchable suggestions. Counts exclude tests; custom selectors
and dynamic render paths may add controls without literal `<select>` markup.

## Findings

### Search controls

| Pattern | Current behavior | Finding |
| --- | --- | --- |
| Shared `AutosuggestSearchInput` and wrappers | Search-as-you-type, clear action, keyboard/pointer suggestion selection, and loading/empty/unavailable states | Used by production search controls, table search, and filter search. Suggestions come from current authorized rows/options or bounded authorized queries. |
| `components/tables/DataTable.tsx` and `ColumnFilter.tsx` | Global table suggestions and searchable checkable column options | Documents use one shared URL-backed search/filter bar; duplicate per-table quick searches are removed. Multi-select filters retain checkbox semantics. |
| Dashboard, profile, settings, billing, reports, approvals, enrollment, documents, receiving, inventory, master-data, and outgoing | Contextual suggestions from currently loaded authorized data/options | Bespoke item/location controls retain their domain behavior; dashboard manual lookup now has a bounded suggestion query and exact verification on selection. |
| Scanner/QR inputs | Exact code capture and verification | Stay scan-ready and exact-match; they do not substitute records. |

Representative search-control files:

- `components/tables/DataTable.tsx`, `components/tables/ColumnFilter.tsx`
- `components/ui/SearchInput.tsx`, `components/ui/FilterSearchInput.tsx`
- `components/dashboard/DashboardOmniSearch.tsx`, `components/dashboard/MasterInventoryTable.tsx`
- `components/profile/HelpGuideLibrary.tsx`
- `components/settings/SecuritySettingsView.tsx`, `components/settings/UserManagementGrid.tsx`
- `app/(authenticated)/documents/_components/DocumentsFilterBar.tsx`
- `app/(authenticated)/documents/_components/DocumentsFilterableTable.tsx`
- `app/(authenticated)/approvals/_components/ApprovalsFilterableTable.tsx`
- Reports, billing ledgers, contract tables, and the enrollment location map.

Search-control source inventory (tests excluded):

- `components/tables/DataTable.tsx`, `components/tables/ColumnFilter.tsx`
- `components/ui/SearchInput.tsx`, `components/ui/FilterSearchInput.tsx`
- `components/dashboard/DashboardOmniSearch.tsx`, `components/dashboard/MasterInventoryTable.tsx`
- `components/profile/HelpGuideLibrary.tsx`
- `components/settings/SecuritySettingsView.tsx`, `components/settings/UserManagementGrid.tsx`
- `components/reports/VmiBillingTable.tsx`, `components/reports/ReportsHeader.tsx`, `components/reports/ReportWorkspace.tsx`, `components/reports/CustomReportBuilderModal.tsx`
- `app/(authenticated)/approvals/_components/ApprovalsFilterableTable.tsx`
- `app/(authenticated)/billing-pricing/_components/VmiDailyBalanceLedgerTable.tsx`, `VmiContractTermsTable.tsx`, `TradingRateCardsTable.tsx`, `TradingMarginLedgerTable.tsx`
- `app/(authenticated)/billing-pricing/contracts/_components/ContractTableClient.tsx`
- `app/(authenticated)/documents/_components/DocumentsFilterBar.tsx`, `DocumentsFilterableTable.tsx`
- `app/(authenticated)/enrollment/_components/LocationMapView.tsx`
- `app/(authenticated)/inventory/_components/LocationCountSelector.tsx`, `ItemDetailModal.tsx`, `MultiItemPickListDraft.tsx`
- `app/(authenticated)/receiving/_components/CiplItemPicker.tsx`
- `app/(authenticated)/receiving/new/_components/ItemSearchCombobox.tsx`, `wrr-new-form.tsx`
- `app/(authenticated)/receiving/[wrrId]/receive/_components/LocationCombobox.tsx`, `PutawayLocationSelector.tsx`
- `app/(authenticated)/receiving/[wrrId]/receive/pallet/new/PalletContentsForm.tsx`

Value-dropdown-bearing source inventory (all 58 files found by the source scan):

- `components/billing/SoaStatusSelect.tsx`
- `components/dashboard/CustomizableDashboard.tsx`, `DashboardWorkspaceControls.tsx`
- `components/global/PhoneInputField.tsx`
- `components/items/ItemSearchCombobox.tsx`
- `components/reports/ReportWorkspace.tsx`, `ReportsHeader.tsx`, `CustomReportBuilderModal.tsx`
- `components/settings/InviteUserModal.tsx`, `UserManagementGrid.tsx`
- `components/ui/DatePickerField.tsx`, `FilterSelect.tsx`, `Select.tsx`, `TablePagination.tsx`
- `app/password-recovery/PasswordMfaGate.tsx`
- `app/(authenticated)/approvals/_components/ApprovalsFilterableTable.tsx`, `approvals/[approvalId]/page.tsx`
- `app/(authenticated)/billing-pricing/page.tsx`
- `app/(authenticated)/billing-pricing/_components/LogisticsRateMatrixTable.tsx`, `StatementOfAccountTab.tsx`, `TradingMarginLedgerTable.tsx`, `TradingRateCardsTable.tsx`, `VmiContractTermsTable.tsx`, `VmiDailyBalanceLedgerTable.tsx`
- `app/(authenticated)/billing-pricing/contracts/_components/ContractTableClient.tsx`, `contracts/[id]/_components/ContractPricingRulesTable.tsx`, `contracts/[id]/rules/new/page.tsx`, `contracts/new/NewContractForm.tsx`
- `app/(authenticated)/billing-pricing/trading/policies/_components/PolicyFormModal.tsx`
- `app/(authenticated)/billing-pricing/vmi/contracts/_components/VmiContractTermsModal.tsx`, `vmi/periods/_components/PeriodCloseModal.tsx`, `vmi/periods/[periodId]/_components/ChargeLineForm.tsx`, `PaymentForm.tsx`
- `app/(authenticated)/design-system/page.tsx`
- `app/(authenticated)/documents/_components/DocumentsFilterableTable.tsx`
- `app/(authenticated)/enrollment/_components/LocationMapView.tsx`, `WarehouseRackEditor.tsx`
- `app/(authenticated)/inspection/[id]/_components/InspectionResolutionForm.tsx`
- `app/(authenticated)/inventory/_components/DraImportReview.tsx`, `ItemDetailModal.tsx`, `LocationCountSelector.tsx`, `MultiItemPickListDraft.tsx`, `PickListGenerator.tsx`, `StockCountTab.tsx`
- `app/(authenticated)/master-data/items/_components/bulk-material-import-form.tsx`, `item-form.tsx`
- `app/(authenticated)/master-data/locations/_components/bulk-location-generator-form.tsx`, `location-form.tsx`
- `app/(authenticated)/master-data/parties/_components/party-detail-actions.tsx`
- `app/(authenticated)/migration/_components/MigrationUploadForm.tsx`
- `app/(authenticated)/outgoing/_components/LogisticsLedgerClientTable.tsx`, `OutgoingLedgerClientTable.tsx`
- `app/(authenticated)/portal/inventory/page.tsx`, `portal/labels/page.tsx`
- `app/(authenticated)/receiving/_components/AutoSubmitSelect.tsx`, `CiPlImportModal.tsx`
- `app/(authenticated)/receiving/new/_components/wrr-line-items.tsx`
- `app/(authenticated)/receiving/[wrrId]/page.tsx`, `[wrrId]/edit/_components/WrrHeaderFields.tsx`
- `app/(authenticated)/transfers/new/page.tsx`, `transfers/[transferId]/inspect/page.tsx`

### Dropdowns and selection controls

| Component/pattern | Current behavior | Finding |
| --- | --- | --- |
| `components/ui/Select.tsx`, `FilterSelect.tsx`, `SearchableSelect.tsx` | Searchable single-select combobox with filtered option suggestions | Preserves values, form names, dependent choices, required selection, and authorization boundaries. |
| `components/ui/boardui/Select.tsx` | Visible search field filters the open listbox options | Keyboard and touch selection remain available; rows-per-page picker follows the same contract. |
| `components/tables/ColumnFilter.tsx` | Searchable suggestions with checkable options | Preserves multi-select semantics. |
| Native `<select>` controls | Final scan finds only 2 calendar month/year controls | Dedicated date picker selection stays unchanged. Action menus are outside value-dropdown scope. |

Not every menu is a value selector: action menus remain command menus; date/time pickers remain dedicated date/time controls. The amendment makes every value-selection dropdown searchable, including short enumerated options, per the Product Owner's explicit request.

## Priority issues

- **P1 — Inconsistent suggestions:** Most search inputs return only filtered results after typing and provide no relevant suggestions.
- **P1 — Dropdown search gap:** Shared selectors and most inline native selects cannot filter their choices by text.
- **P1 — Uneven accessibility:** Existing comboboxes differ in combobox/listbox roles, active-descendant state, arrow/Enter/Escape behavior and screen-reader announcements.
- **P1 — Data-boundary risk:** Suggestions must use already-authorized options or authorized server queries. Client filtering cannot broaden the underlying scope.
- **P1 — Operational exception:** Scanner and exact barcode verification fields require exact-match, scan-first behavior; predictive substitutions would risk selecting the wrong physical record.
- **P2 — Multi-select mismatch:** Multi-select filters need searchable checkable suggestions while preserving multiple selections, rather than becoming single-select comboboxes.
- **P2 — State coverage:** Loading, unavailable, offline, no-match, and selected/clear states are not standardized across pickers.

## Apple HIG review (2026-12-16)

- [Search Fields](https://developer.apple.com/design/human-interface-guidelines/search-fields/): explain search scope, clear input easily, search as text is entered when practical, and consider contextual suggestions.
- [Searching](https://developer.apple.com/design/human-interface-guidelines/searching/): use relevant suggestions/completions, make scope clear, and treat persisted search history as a privacy choice.
- [Text Fields](https://developer.apple.com/design/human-interface-guidelines/text-fields/): pair text entry with choices when a combo box fits; keep the field's purpose labelled.
- [Pickers](https://developer.apple.com/design/human-interface-guidelines/pickers/): choose a selection presentation suited to its values and context.

These topics are translated to accessible web patterns alongside WIMS terminology,
floor-priority rules, server authorization, and the approved brand system. This
does not claim Apple-platform conformance.

## Approved implementation contract

Spec 05 R10 and design §8.1 now require contextual suggestions for every
user-facing search field and searchable suggestions for every value-selection
dropdown. Suggestions must remain inside existing authorization/RLS scope;
search history is not persisted; scanner inputs remain exact-match. Implementation
tasks and approvals are tracked in Spec 05 `tasks.md`.

## Implementation status

Audit and migration complete. The final scan found no native value dropdowns
remaining and all identified production search families use contextual
suggestions. The two remaining native selects are dedicated date-picker
month/year controls. The duplicate Documents search was removed; its search and
filters now live in one shared toolbar across tabs. Exact scan verification,
action menus, and dedicated date/time controls retain their separate semantics.
Focused Vitest verification passed 31 tests across five suites. The
`MultiItemPickListDraft` suite could not load because the test environment
cannot resolve the `server-only` import; typecheck was not run.
