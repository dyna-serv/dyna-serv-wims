# Transfer & Inspection — Requirements

Status: Approved
Updated: 2026-08-14 (Aligned with Unified UI/UX & Visual Design System)

## 1. Purpose and scope

This feature governs controlled internal movement of inventory between physical `locations` within the warehouse, together with inspection and exception handling specific to transfers and aging inventory.

"Transfer" means location-to-location movement inside the single warehouse. "Inspection" covers both inbound inspection cases (shared data model initialized by `07`) and Daily Inspection of aging inventory.

### Terminology Alignment
Across all user-facing transfer and inspection screens, forms, and headers:
- **Organization** replaces Party.
- **Inventory Model** replaces Flow Type.
- **Organization Portal** replaces Party Portal.
- **Master Inventory** (`/inventory`) is the page and the Daily Inspection initiation surface (decision D4, 2026-12-10). **Stock View** is a tab on that page, not a replacement for it.
- **Inspection** replaces Daily Inspection in UI labels.

*(Note: `parties` and `flow_type` remain canonical database identifiers.)*

## 2. Actors and workflow surfaces

- **Requestor/operations user** — creates internal transfer requests with source, destination, items/lots, and quantities.
- **Supervisor/reviewer** — approves transfer requests and resolves inspection candidate queues.
- **Warehouse staff** — executes physical movements and scan confirmations on handheld devices (`/transfers`, `/inspection`).
- **Inspector** — records transfer and aging inspection decisions.

## 3. Functional requirements

### R1. Internal location transfer

1. Authorized users SHALL request movement from one active source location to a distinct active destination location (`/transfers`).
2. Requests specify item, lot, Inventory Model (`vmi`, `trading`, `supplies`), quantity, source, and destination.
3. Server validates source balances, lot status (`available`), and location CBM capacity.

### R2. Inspection of aging inventory

1. Single shared inspection record structure (`inspection_cases`, `inspection_evidence`, `inspection_dispositions`).
2. An aging Inspection is initiated directly from the **Master Inventory** dashboard (`/inventory`) by selecting aging candidate lots.
3. The inspection queue (`/inspection`) displays candidate lots, quarantine reasons, and resolution controls.
4. Split disposition is supported: e.g., for 10 inspected items, 3 may be `reject` (routed to rejects location) and 7 `return_to_stock` (returned to suggested storage location). Total must equal inspected quantity.

### R3. Visual design system & 3-component error feedback

1. Floor scan flows (`/inspection/[inspection_id]`) enforce 64px full-width primary CTAs, 16px minimum text size, and solid surfaces (`#F3F6FE` background, `#FFFFFF` cards).
2. Navigation is strictly hidden during active scan loops.
3. All error states display 3-component error feedback (**What happened**, **Why it failed**, **Next Action / Solution**).

## 4. Acceptance criteria

- [ ] Internal location transfers validate source/destination locations and CBM capacity.
- [ ] User-facing UI labels use Organization, Inventory Model, Stock View, Organization Portal, and Inspection exclusively.
- [ ] Aging Inspection initiates directly from the Master Inventory dashboard (`/inventory`).
- [ ] Split dispositions (reject / return_to_stock) enforce total balance equality.
- [ ] 3-component error feedback is present on all scan and validation errors.

## Material expiry policy amendment (2026-11-04)

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

Preserve held/rejected/quarantined exclusions; record return, reject, hold, or authorized write-off without silently deleting physically present stock or bypassing reservations.

The linked approved amendment governs this feature's expiry behavior. Its specification sign-offs authorize implementation; applicable unit, real-Postgres, security, integration and E2E checks remain mandatory before implementation completion is claimed.

## Reconciled amendment — inspection cases, sampling, and holds (2026-12-10)

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

Source: `23-carton-level-traceability/amendment-inspection-sampling-and-holds.md`.

- **One inspection case per lot group** at receiving (Product Owner decision 2026-12-10, in conversation). One case per lot segment for stored stock (drafted default; open).
- **Sampling from storage** removes one carton as a breakout event, labels it, and moves it to an Inspection position as a loose group. The pallet stays in its position and remaining stock stays available (R-IN-3 to R-IN-5).
- **Whole-pallet hold** moves the pallet to one empty Inspection position (R-IN-6).
- **Outcomes:** pass returns quarantined stock to available; fail moves it to rejects with return-to-vendor; hold stays quarantined (R-IN-7).
- **Discrepancy and inspection case are separate records** (R-IN-8).

## Approved amendment — inspection cases from picking (2026-12-20)

When damage is found during outbound picking, the worker can open a linked Inspection case while keeping good cartons in the pick flow and demand open. The damaged whole-carton quantity is isolated at an Inspection location through an online, authorized, atomic quantity/location split. A child Pallet ID is created only when damaged stock is physically moved to a separate pallet; parent lineage is required. Case resolution requires online capability, evidence, accountable actor, and auditable disposition. Offline evidence capture is limited to encrypted queued photos/notes under Spec 03 and does not change stock or resolve a case.

Approval: Product Owner User; second approver System standing approval convention, 2026-12-20.

## Approved clarification — outbound Pallet ID and count contract (2026-12-21)

An intact whole pallet moved to Inspection retains its existing Pallet ID. A child Pallet ID is created only when damaged stock is physically separated onto a different pallet, with the original Pallet ID recorded as parent. The linked pick-allocation reconciliation records cumulative good, damaged, and missing whole-carton counts that sum exactly to the allocation's reserved carton quantity; good includes already-picked and remaining-good cartons, with picked as a separate sub-count. Base quantities use frozen SPQ. An unaccounted count remains blocked. Source allocation/reservation changes, Inspection case, physical movement, and audit evidence commit atomically with idempotent retry behavior.

Approval: Product Owner User, explicit answers in conversation, 2026-12-21; second approver System standing approval convention.
## Approved amendment — inspection cases from picking (2026-12-20)

When damage is found during outbound picking, the worker can open a linked Inspection case while keeping good cartons in the pick flow and demand open. The damaged whole-carton quantity is isolated at an Inspection location through an online, authorized, atomic quantity/location split. A child Pallet ID is created only when damaged stock is physically moved to a separate pallet; parent lineage is required. Case resolution requires online capability, evidence, accountable actor, and auditable disposition. Offline evidence capture is limited to encrypted queued photos/notes under Spec 03 and does not change stock or resolve a case.

Approval: Product Owner User; second approver System standing approval convention, 2026-12-20.
