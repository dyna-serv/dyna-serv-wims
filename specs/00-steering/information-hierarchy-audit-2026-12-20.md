# Information Hierarchy Audit — 2026-12-20

**Status:** Source-level audit complete; authenticated visual verification remains open  
**Scope:** All 85 `app/**/page.tsx` route templates and 78 source files containing forms, search/filter controls, or form hooks  
**Question:** Can users tell what a screen is for, which information belongs together, what is primary, and what can be edited?

## Product direction

- **Product:** A warehouse inventory and workflow system for floor operators, office staff, supervisors, administrators, and organization users.
- **Character:** Precise, calm, operational.
- **World:** Warehouse labels, stock records, receiving documents, and movement trails.
- **Moments:** Stock and workflow status; a real pallet or item record with its traceability.
- **Signature:** Record identity stays visible while its stock, workflow, and history are grouped underneath.

## Method and limits

- Enumerated every route template under `app/`; parameterized templates count once. Reviewed route-level heading and section structure, shared `PageHeader`/`PageSection`, detail-card patterns, edit forms, workflow forms, and the current design and message guides.
- Classified forms by user task: create/edit master data, configuration, financial edits, workflow commitment, search/filter, import, and account/profile. A source file with multiple related controls counts once.
- Compared presentation decisions with the approved feature requirements/design/tasks where implementation changes could affect workflow.
- This is a source audit. It does not establish that every permission-dependent state, saved/empty/error state, or desktop/mobile rendering was visually observed in a signed-in browser. Those need role and viewport evidence before being called verified.
- No feature contract or schema was changed. No global typography/layout change was made because the route templates currently use competing heading scales and a global choice must be resolved against the approved steering typography and the user's 18px dashboard direction first.

## Review criteria

1. The page identity and record identity appear before supporting detail.
2. Related values share a labeled group; unrelated status, metadata, totals, and actions are not mixed into one undifferentiated block.
3. Section headings are visibly subordinate to the page title and consistent at the same level.
4. Edit forms group fields by the record concepts users recognize, keep labels beside their controls, distinguish required from optional values, and keep the save/cancel action with the form.
5. Workflow screens foreground the current step and the next valid action; irreversible actions get a review point without repeating the same summary everywhere.
6. Narrow layouts preserve reading order, labels, values, actions, and focus order without clipping or forcing a crowded row.
7. Empty, unavailable, loading, validation, and success states say what happened and what the user can do next.

## Route coverage and audit outcome

Each route template below was included in the source pass. Family notes summarize shared hierarchy patterns; they do not claim every runtime state was browser-observed.

| Family | Route templates | Source audit outcome |
|---|---|---|
| Public and shell | `/login`, `/accept-invite`, `/password-recovery`, `/`, `/dashboard`, `/design-system`, `/profile`, `/sync` | Auth/account forms have a clear single task. Dashboard and shell remain the largest typography and density outliers; the current `/design-system` examples do not establish one runtime heading scale. |
| Approvals | `/approvals`, `/approvals/mine`, `/approvals/[approvalId]` | Queue/detail distinction is clear. Approval detail has many same-weight section headings and a long content stack; primary decision context should stay first, with supporting audit/history grouped lower. Verify each approval kind and permission state in browser. |
| Billing and pricing | `/billing`, `/billing-pricing`, `/billing-pricing/contracts`, `/billing-pricing/contracts/new`, `/billing-pricing/contracts/[id]`, `/billing-pricing/contracts/[id]/rules/new`, `/billing-pricing/soa`, `/billing-pricing/soa/[id]`, `/billing-pricing/trading/policies`, `/billing-pricing/vmi`, `/billing-pricing/vmi/contracts`, `/billing-pricing/vmi/periods`, `/billing-pricing/vmi/periods/[periodId]`, `/billing-pricing/vmi/permits/[partyId]` | Lists, contract detail, period operations, and financial forms are separate tasks. Period detail exposes several distinct operations; keep period identity/status first, then balances, payment/document history, and controls as separate groups. Verify financial permission variants. |
| Documents and reports | `/documents`, `/reports` | Search/list and report configuration are distinct. Review filter drawer/modal states, report-builder field order, and export feedback at narrow widths. |
| Enrollment and master data | `/enrollment`, `/enrollment/locations/edit`, `/master-data/parties`, `/master-data/parties/new`, `/master-data/parties/[partyId]`, `/master-data/parties/[partyId]/edit`, `/master-data/items`, `/master-data/items/new`, `/master-data/items/import`, `/master-data/items/[itemId]`, `/master-data/items/[itemId]/edit`, `/master-data/locations`, `/master-data/locations/new`, `/master-data/locations/bulk`, `/master-data/locations/[locationId]`, `/master-data/locations/[locationId]/edit` | Detail and form route pairs provide a clear view/edit separation. The create/edit forms have different field models by entity and should retain those separate groupings; review conditional item fields and location capacity/layout dependencies as one concept each. |
| Inventory | `/inventory`, `/inventory/cartons/[cartonId]`, `/inventory/pallets/[palletId]` | Stock list and traceability details use different content density. Pallet detail currently mixes identifying metadata and stock counts under “Overview”; separate those groups and progressively disclose movement history only after its approval boundary is resolved. |
| Pick and dispatch | `/pick-lists`, `/pick-lists/[pickListId]/edit`, `/pick-lists/[pickListId]/pick`, `/pick-lists/[pickListId]/pick-work`, `/pick-lists/[pickListId]/dispatch`, `/pick-lists/[pickListId]/receipt`, `/pick-lists/[pickListId]/print` | The routes follow the workflow sequence. Keep list-line content, scan progress, commitment review, and final receipt distinct. Print pages are document layouts and should not inherit interactive-table density rules. |
| Receiving | `/receiving`, `/receiving/new`, `/receiving/[wrrId]`, `/receiving/[wrrId]/edit`, `/receiving/[wrrId]/pre-alert`, `/receiving/[wrrId]/receive`, `/receiving/[wrrId]/receive/pallet/new`, `/receiving/[wrrId]/receive/pallet/[draftId]/label`, `/receiving/[wrrId]/receive/pallet/[draftId]/place`, `/receiving/[wrrId]/receive/pallet/[draftId]/split`, `/receiving/[wrrId]/receipt`, `/receiving/[wrrId]/print` | Entry, staged WRR, receive, placement, split, and receipt have distinct steps. Do not mix expected CIPL references with physically recorded pallet contents. Verify import parse/mapping/error/ready states and mobile step progression separately. |
| Outgoing | `/outgoing` | Operational queue and action surface. Confirm filters stay in the list toolbar, and keep each line's exceptions next to that line. |
| Transfers | `/transfers`, `/transfers/new`, `/transfers/[transferId]`, `/transfers/[transferId]/execute`, `/transfers/[transferId]/inspect` | Create, inspect, execute, and detail are properly distinct tasks. Preserve source/destination, item/lot, requested/confirmed quantity, and disposition as separate named groups. |
| Inspection | `/inspection`, `/inspection/[id]` | Queue and resolution detail are distinct. Keep reason/evidence separate from disposition controls; review conflict and unavailable data states. |
| Settings and migration | `/settings`, `/settings/general`, `/settings/security`, `/settings/team`, `/migration`, `/migration/success` | General/security forms use a shared save bar; team/role editing is a separate permission task. Migration progress and terminal outcomes should remain separate from the upload configuration. |
| Organization portal | `/portal`, `/portal/documents`, `/portal/inventory`, `/portal/labels`, `/portal/notifications`, `/portal/orders` | Read-only organization views are grouped by task. Validate organization-scoped empty/error states and mobile table-to-card order for each view. |

## Cross-screen findings

### P1 — Heading hierarchy is not shared

`components/ui/Page.tsx` gives all `PageHeader` titles one token and all `PageSection` titles another. Route templates also use `text-headline-xl`, `text-headline-lg`, `text-headline-md`, `text-data-display`, literal `text-2xl`/`text-xl`, and mixed typography classes. Some screens use a section title at the same scale as another screen's page title. This makes visual priority shift by route and can make otherwise tidy forms and views feel oversized.

**Recommendation:** settle a shared page title, section title, subgroup title, and body scale, then migrate by page family with explicit floor exceptions. Keep the user's requested dashboard scale at 18px heading / 16px subheading. Do not blindly make every detail title 18px: record IDs and floor step titles need their approved emphasis.

### P1 — Detail pages can be too flat

Approval detail has numerous equally styled `h2` sections. WRR and transfer detail have multiple blocks that mix workflow state with supporting fields. The layout needs a three-level structure: record/workflow identity, primary operational summary, then supporting data/history. Avoid repeating the full record summary in every child section.

**Recommendation:** align repeated detail screens around that order and use concise section titles, metadata lists for stable facts, and disclosure for long historical content where product specs allow it.

### P1 — Form models need visible group titles

Master-data and workflow forms have their own controls, but not all long forms make the conceptual groups apparent before users scan the fields. Review labels and fieldsets in: item model-dependent fields; party identity, contacts, and business relationships; location identity and capacity; contract terms, pricing rules, and effective dates; WRR expected references; pallet contents, location allocation, and confirmation; account/security preferences; and report criteria/output.

**Recommendation:** name groups with plain noun phrases users recognize, reserve fieldsets for genuinely related controls, and keep dependent fields immediately beside their controlling choice. Do not add headings around every short two-field form.

### P2 — Responsive hierarchy needs evidence

The source contains multiple responsive strategies (stacked cards, horizontal-scroll tables, and paired desktop/mobile presentations). Source classes alone do not establish that card information remains in the correct order or that long values and actions fit. Route-specific review must check smallest and largest supported widths, keyboard focus, and larger text where available.

### P2 — Search, filters, and actions compete on dense lists

Shared list rules put search, filters, and primary actions together in the list toolbar. Several route families have route-owned filters and tables, so the exact implementation needs a route checklist. Keep filters behind one clearly named control when the table card is crowded; expose selected-filter count and reset/apply affordances in the panel, and keep column-specific filtering separate where it belongs to the column.

## Form-bearing source coverage

The 78 matching source files include actual edit/create forms and task controls, not 78 independent CRUD forms. Reviewed these form families:

- **Account:** login, invite acceptance, password recovery, profile.
- **Master data:** organization, item, location, bulk item import, bulk location generation, warehouse layout/capacity.
- **Receiving:** WRR creation/edit, CIPL import/mapping, pre-alert, receiving scan, pallet contents, placement, split, label.
- **Pick/dispatch and transfers:** list edit, pick/scan/review, dispatch commitment, transfer create/execute/inspect.
- **Inspection and approvals:** resolution, evidence/decision controls, approval-specific actions.
- **Commercial/financial:** contract create/rules, policy/terms, VMI permit, period charge/correction/issue/payment/close/redelivery.
- **Settings and reports:** general/security/team/role, dashboard customization, report criteria.
- **List controls:** query search, shared and route-specific filters, pagination, saved views, and dropdown selection.

## Safe implementation boundary

The pallet detail grouping is a clear candidate, but the current `amendment-pallet-shared-location-allocation-2026-12-20/tasks.md` is Draft. The user-approved unslop direction does not replace the repository's rule that code must follow approved feature tasks. Keep the proposed pallet grouping in this audit until that amendment is approved. The shared heading scale likewise needs an explicit steering decision before a system-wide code change.

Other route-local form spacing work is tracked separately in [form-action-spacing-audit-2026-12-20.md](form-action-spacing-audit-2026-12-20.md). It addresses action-row spacing and the country selector, not the full information-hierarchy pass.

## Guidance reviewed

- Approved feature contracts and `specs/00-steering/ui-ux-design-plan.md`; user-facing state guidance in `specs/00-steering/error-message-writing-guide.md`.
- Apple Human Interface Guidelines: [Layout](https://developer.apple.com/design/human-interface-guidelines/layout/) for visual grouping, order, progressive disclosure, and adaptability; [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility/) for readable, operable controls and meaningful hierarchy; [Typography](https://developer.apple.com/design/human-interface-guidelines/typography/) and [Inputs](https://developer.apple.com/design/human-interface-guidelines/inputs/) for readable type and form control labeling. Apple-specific controls are not copied into this web UI.
- Local `unslop` guidance was applied as a review lens for deliberate spacing, quiet chrome, consistent typography, and product-specific data moments. It did not override approved workflow requirements.

## Completion criteria for the visual pass

- Review every route listed above at desktop and mobile widths, including empty/loading/error/success states that exist on the route.
- Review role-gated routes with an authorized account for each owning role/capability, including denied and read-only states.
- Record screenshots or reproducible evidence for each changed family; confirm keyboard order, focus visibility, and responsive wrapping.
- Close the shared heading-scale decision and any Draft feature amendment before implementing changes that depend on them.
