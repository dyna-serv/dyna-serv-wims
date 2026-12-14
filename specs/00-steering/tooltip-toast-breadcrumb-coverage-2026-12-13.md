# Tooltip, toast, and breadcrumb coverage — 2026-12-13

**Status:** Approved by the Product Owner in conversation on 2026-12-13.
**Scope:** Progressive help and action feedback across the existing UI. This does not alter business rules, permissions, calculations, or workflow state.

## Shared interaction rules

- Use the shared `Tooltip` for short, supplemental explanations on office surfaces. Attach it to an explicit help/info control for unfamiliar business terms; do not require hover to discover that help exists. Keyboard focus must reveal the same content.
- Tooltips must not be the only place where a floor user can learn a required instruction. Floor and active scan flows keep actionable explanations inline; do not add floor tooltips or toasts.
- Do not wrap every occurrence of a word. Explain the first visible occurrence in a page/section, field labels whose meaning changes a decision, unfamiliar table headings, and abbreviated metrics. Avoid common language and self-explanatory controls.
- Keep tooltip text to one or two short sentences. Define the term in the context of this system and clarify the practical effect; do not restate the label.
- Use shared `PageBreadcrumb` on office detail/create/edit routes. Keep current entity/page as the current crumb, use a meaningful parent label, and omit breadcrumbs from floor scan loops and printed documents.
- Use the shared toast region for brief office action feedback when the result is confirmed and the user can continue working. Include an action only when it is useful; action toasts remain until dismissed. Do not duplicate an inline result, validation error, or persistent workflow state with a toast. Never report success before the server confirms it.
- Floor, offline-critical, validation, and recovery feedback remains visible inline. A toast is not the only signal for a stock, scan, commitment, billing, or migration outcome.

## Tooltip content inventory

Definitions below are starting copy grounded in the approved feature contracts. Keep canonical business behavior in the owning specs; if a definition conflicts, the owning spec wins.

### Billing and pricing (`/billing`, `/billing-pricing/**`)

| Term / UI location | Suggested explanation |
|---|---|
| VMI (page header, model selector) | Vendor-owned stock stored in the warehouse. Storage and handling are billed under the organization's VMI contract. |
| Trading (model selector, pricing pages) | Warehouse-owned stock bought and sold by the business. The document price is the final transaction price. |
| CBM / CBM per day (rate cards, ledger columns) | Cubic metre volume. A CBM-per-day rate charges for the volume stored on each billable day. |
| Billing period (period list/detail) | The date range whose eligible storage and service activity is combined into one VMI statement. |
| Daily balance / billable balance (ledger heading) | The eligible stock quantity or volume recorded for a billing day, used by the period calculation. |
| Handling IN / Handling OUT (rate type) | A contract charge for eligible inbound receiving / outbound release handling activity. |
| Recurring fee (contract/rate card) | A contract charge that repeats at its configured frequency, independent of an individual stock movement. |
| Ad-hoc charge / charge line (period detail) | A separately recorded approved charge for this billing period; it is included in the issued period documents. |
| Issued period / Issue period (period detail/action) | Issuing creates the official period documents and locks the period against ordinary edits. |
| Correction / revision (period detail) | A correction voids the issued period and creates a replacement draft. The historical documents remain preserved. |
| SOA / Statement of Account (directory, document actions) | The period's account statement summarizing charges, payments, and the amount due. |
| Forex / exchange rate (Trading/VMI pricing) | The currency conversion rate used to express or lock a transaction amount in its billing currency. |
| Permit (VMI contract section) | An organization-specific authorization or compliance record required for the applicable VMI service. |
| Manpower hours (contract/rate configuration) | Recorded labor time used to calculate a configured manpower charge. |
| Price freeze / frozen price (Trading pick/order details) | The transaction price captured for this document; later rate changes do not rewrite the document price. |
| VMI document price (where shown) | A per-release reference only. VMI billing is calculated from the period average, not from one release's document total. |

### Data migration (`/migration` and opening-stock import surfaces)

| Term / UI location | Suggested explanation |
|---|---|
| Data migration (page intro) | Importing existing warehouse records into WIMS while preserving their source and review history. |
| Opening stock (import action) | The initial on-hand quantity recorded for stock that existed before WIMS began tracking its movements. |
| Source / provenance (review table, details) | The legacy file or record from which an imported value came; retained so it can be traced back. |
| DRA import (file/import control) | Import from the DRA source workbook. Review mapped items and exceptions before committing the imported records. |
| CIPL (document/import field) | Commercial Invoice and Packing List supplied for a receiving record; it supports reconciliation and does not by itself define pallet contents. |
| Exception (migration review) | A source row that could not be safely mapped or validated automatically and needs an operator's review or resolution. |
| Match confidence (mapping suggestion) | How strongly the source value matches a WIMS record. Suggested matches still need confirmation unless the screen explicitly marks an automatic exact match. |
| Rate selection / historical rate (billing migration) | The selected contract rate used to translate legacy activity into the corresponding billing record. Review the source period and unit before accepting it. |
| Lot provenance (inventory import detail) | The source and history associated with an imported lot, retained to explain where the stock record originated. |
| Commit import (primary action) | Saves the reviewed import into WIMS. Review unresolved exceptions first; the result is recorded only after the server confirms it. |

### Inventory (`/inventory`, Master Inventory, stock and lot details)

| Term / UI location | Suggested explanation |
|---|---|
| On hand (quantity heading) | Quantity physically recorded in stock, including portions already committed to an outbound task. |
| Available (quantity heading) | Quantity that can currently be allocated after commitments and eligibility rules are applied. |
| Committed / reserved (lot row) | Stock set aside for an approved or active outbound commitment; it is not available for another allocation. |
| Lot (lot row/detail) | A traceable group of received stock with shared item and receipt identity; its quantity and history are tracked separately. |
| FIFO (allocation recommendation) | First In, First Out: prefer the eligible stock received earliest. |
| FEFO (allocation recommendation) | First Expired, First Out: prefer eligible stock with the earliest expiry date. |
| SPQ / Standard Pack Quantity (quantity control) | The enrolled number of base units in one standard package. Entered quantities must follow this pack size where required. |
| Base unit (quantity display/form) | The item's smallest tracked quantity unit. Box/carton and CBM values are derived from the item's packaging details. |
| CBM (inventory quantity/volume) | Cubic metre volume calculated from the item's packaging dimensions and quantity. |
| Item Code / provisional code (Master Inventory) | The code used to identify the item in this inventory model. A provisional code is an internal fallback until the model-specific code is assigned. |
| Pending PO assignment (provisional code badge) | The displayed code is temporary; the Trading purchase-order process has not assigned the final item number yet. |
| Inspection hold / quality unavailable (lot status) | Stock is excluded from allocation while its inspection or quality status prevents release. |
| Expiry blocked / acknowledgement required (lot status) | The configured expiry policy either prevents release or requires an explicit authorized acknowledgement before release. |
| Location (stock row/filter) | The warehouse position where this stock is recorded. A lot can span multiple locations. |
| Stock count / reconciliation (tab/action) | Comparing the physical count with the recorded quantity and reviewing any difference before the adjustment is confirmed. |
| Transfer (queue/tab) | Moving stock between warehouse locations while retaining its item and lot traceability. |
| Pallet ID (traceability detail) | The system-issued identifier for a physical pallet and its recorded contents. |
| Carton traceability (lot detail) | The registered carton labels associated with the lot, used to verify which cartons can be allocated. |

### Other repeated business terms (add when the corresponding page is touched)

| Term | Suggested explanation |
|---|---|
| WRR / Warehouse Receiving Report | The receiving record used to compare expected inbound goods with what was physically received. |
| Pick list | The authorized list of items and quantities to pick for an outbound request. |
| Acknowledgement receipt | The priced document recording the goods acknowledged as released to the recipient. |
| Organization | A business or internal entity enrolled in WIMS and associated with its own records and permissions. |
| Inventory Model | The operating and ownership model applied to the stock, such as VMI, Trading, or Supplies. |
| OS&D | Over, Short, and Damaged: receiving discrepancies where quantity or condition differs from what was expected. |

## Toast placement inventory

Use one short message after confirmed completion; use inline alerts for anything that needs detail, correction, or a decision.

| Surface / action | Toast? | User feedback contract |
|---|---:|---|
| Billing: add/remove a charge line, record payment, issue/correct a period, redeliver documents | Yes, on office screens | Name the confirmed action and period/document; keep detailed failure reasons and validation inline. Do not toast for opening a modal or starting local edits. |
| Billing: generate/download/export a report or statement | Yes, where completion is confirmed | Distinguish “download started” from “file generated”; name the report/document and next action. |
| Migration: upload, parse, map, resolve, or commit | Conditional | Show parse/import completion only after server confirmation. Row exceptions and counts stay in the review UI. Never toast “imported” while unresolved rows remain or before commit completes. |
| Inventory: export, save a view/filter, or complete an office-only administrative update | Yes, when confirmed | Name the exported/saved result. Keep stock allocation, inspection, count discrepancy, expiry, and transfer outcomes inline beside affected records. |
| Inventory: generate/commit a pick list or reserve stock | No toast-only feedback | Keep confirmation and any changed quantities visible in the workflow; these actions affect physical stock and need persistent context. |
| Generic office form save | Conditional | Toast only when the user leaves the form in place and the confirmed result is otherwise not visible. If the page already shows a success panel, do not duplicate it. |
| Any validation, permission denial, offline block, stale data, or failed request | No success toast | Use inline field errors or the canonical alert with recovery action. An error toast may supplement, never replace, that information. |
| Floor route or active scan flow | No | Keep scan, connectivity, quantity, and confirmation feedback inline and visible. |

## Breadcrumb coverage inventory

- Add/use the shared breadcrumb on office detail, nested configuration, edit, and create routes when there is a meaningful parent destination.
- Billing: contract list → contract detail → rule creation; VMI periods → period detail; SOA directory → statement detail; permit directory/organization → permit detail.
- Migration: migration landing → upload/review result detail, where both levels exist.
- Inventory/master data: inventory register → item/lot detail; master item/organization/location list → record detail/edit; stock count list → count/reconciliation detail.
- Receiving, picking, transfers, approvals, and reports: retain a breadcrumb/back link only on office routes with stable parent pages. Use the entity number/name as the current crumb and hide breadcrumbs in print output.
- Floor scan/receive/putaway/pick/dispatch steps: no breadcrumb. Keep the direct, large back/recovery action defined by the floor route contract.

## Application order

1. Billing and pricing, data migration, inventory/Master Inventory: add the high-value business-term help affordances from the tables above.
2. Shared office create/detail routes: complete `PageBreadcrumb` adoption and remove duplicate/ad-hoc trails where safe.
3. Office action feedback: route confirmed, non-duplicative outcomes through the shared `toast` API; keep floor and operational-state outcomes inline.
4. Sweep remaining routes by first-occurrence terms and decision-bearing controls; add entries to this coverage list as pages are covered.

## Initial implementation record

- Added `BusinessTermHelp`, a shared icon control built on the existing accessible `Tooltip` primitive, with a 44px office target, visible focus, and a descriptive accessible name.
- Added glossary entry points to the VMI billing overview (CBM, storage rate/footprint, accrued fees, daily balance replay), SOA archive (SOA, locked FX, period close), migration workspace (opening stock, staging, UBoT VMI snapshot), and Master Inventory register (SPQ, CBM, FIFO/FEFO, available quantity).
- Shared `PageBreadcrumb` and `toast`/`Toaster` primitives predate this pass. Existing breadcrumbs and toast callers remain governed by the route and placement rules above. This pass did not add redundant toast calls where billing, migration, or inventory already show an inline confirmed result.
- Remaining work: sweep all other routes for business terminology and missing office breadcrumbs; assess each confirmed office action for missing toast feedback; manually review keyboard/touch behavior and responsive placement in a rendered browser.

This is a coverage register, not a claim that every listed occurrence is already implemented. Completion should be recorded against each route/component and manually reviewed at office and floor breakpoints.
