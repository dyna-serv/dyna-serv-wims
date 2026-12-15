# Carton-Level Traceability — Requirements

Status: Approved
Approved: 2026-08-28

## Approved pallet-based end-to-end handling-unit amendment — 2026-12-15

See [`amendment-pallet-based-end-to-end-workflow.md`](amendment-pallet-based-end-to-end-workflow.md). Retain digital carton identities and immutable original pallet provenance while tracking a separate current handling unit. Default physical verification uses one QR per pallet or outbound handling unit and a manifest with confirmed quantities; individual carton scans remain for legacy/explicit cases. Transfers, splitting, picking, staging, and dispatch conserve quantities and use existing balances, commitments, transactions, and audit history.

## Purpose

Every physical carton must have one globally unique, never-reused Carton ID.
The Carton ID identifies the physical carton; the existing item code identifies
the product. QR and Code 128 are interchangeable transport formats and contain
the Carton ID only. Mutable owner, location, quantity, status, and transaction
data remain database fields.

## Requirements

1. The system SHALL persist a unique Carton ID for every received physical
   carton and SHALL never reuse an issued ID, including after cancellation,
   delivery, destruction, or closure.
2. A carton SHALL reference the existing item, lot, WRR line, owner party,
   supplier party, and current location where those records exist. Product
   master data SHALL NOT be duplicated into the carton record.
3. Carton lifecycle changes SHALL be append-only in an immutable history:
   expected, received, accepted, rejected, put_away, available, allocated,
   picked, dispatched, delivered, returned, damaged, lost, or cancelled.
4. Receiving SHALL resolve a scanned Carton ID before changing receiving or
   inventory state. It SHALL reject unknown, duplicate, wrong-item,
   wrong-shipment, cancelled, damaged, wrong-owner, and wrong-warehouse scans
   with a recoverable reason.
5. Receiving SHALL preserve expected, physically received, accepted, rejected,
   outstanding, and variance carton/quantity values independently. Missing
   cartons SHALL NOT create inventory; rejected cartons SHALL NOT become
   available inventory.
6. A receiving discrepancy SHALL be created when actual carton count or
   accepted quantity differs from expected quantity. Supervisors resolve the
   discrepancy with a disposition; receivers record observations only.
7. Pick-list and dispatch scan evidence SHALL reference actual Carton IDs. An
   unallocated carton SHALL NOT be picked or dispatched without an authorized
   exception.
8. Search and traceability surfaces SHALL be able to follow a carton through
   item, owner, supplier, WRR, receipt, location, pick list, dispatch, delivery,
   and future billing/POD references without mutating historical events.
9. Generated labels SHALL show the Carton ID, item code, description, quantity,
   lot, and optional owner/supplier/warehouse text, while the machine-readable
   payload remains the Carton ID.
10. Existing aggregate lot inventory and `inventory_units` behavior SHALL
    remain compatible during migration. This feature adds carton identity and
    history; it does not create a second inventory ledger.

11. Stage 1 pick-list commitment SHALL assign and reserve exactly one existing
    Carton ID for each committed box, tied to the exact pick-list line, item,
    lot, and location. Carton identities are selected by the server from
    current eligible inventory; client-supplied Carton IDs are never authority.
12. Dispatch SHALL accept one QR belonging to the assigned carton set for
    each committed line. That scan confirms the line's full preassigned carton
    set by operator attestation that the line was gathered and jackwrapped;
    it is not independent per-carton verification. An unassigned carton QR
    SHALL NOT confirm a line.
13. The To Pick review/approval screen SHALL remain non-scanning. Dispatch is
    the only carton scan phase, and the final dispatch command SHALL reuse the
    accepted carton scans without requiring an additional line scan.
14. Carton assignment, line-level scan evidence, status transition, and
    carton history SHALL stay consistent with aggregate commitment/dispatch
    quantities. If exact carton identities cannot cover a line, commitment
    SHALL fail closed instead of inventing identities or falling back to
    aggregate-only tracking.

## Out of scope for the first vertical slice

Delivery/POD and contract-specific billing events will consume the carton
history contract in their owning approved specs. They are not duplicated here.

## Sign-off

- Technical Lead: User / System, 2026-08-28
- Product/Operations Lead: User / System, 2026-08-28

## Approved amendment — exact outbound carton assignment and scan evidence (2026-11-04)

- Product Owner sign-off: Lauren, 2026-11-04 (explicit approval to proceed and selection of the verifiable workflow).
- Second sign-off: System standing approval convention, 2026-11-04.

### Product Owner refinement (2026-11-04)

- Reserve exact existing carton IDs at commitment, but use one matching assigned-carton QR per line in Dispatch to reduce floor scanning. This is an operator attestation of the preassigned jackwrapped line, not independent verification of each carton.
- Product Owner sign-off: Lauren, 2026-11-04.
- Second sign-off: System standing approval convention, 2026-11-04.

## Pending 2026-12-13 content-model amendment

The [Mixed Pallet Contents and Pallet-Level Receipt Commit amendment](amendment-mixed-pallet-contents.md) records the proposed replacement for single-item/one-lot pallets and line-wide receiving commits. Existing approved requirements remain the baseline until the amendment's second sign-off and dependent tasks are reconciled.

## Reconciled amendments — pallet-first identity and scanning (2026-12-10; clarified 2026-12-15)

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

Sources: `amendment-pallet-label-format.md`, `amendment-scan-per-pallet.md`, `amendment-label-printing-placement.md`, `amendment-one-pallet-per-position.md`, `amendment-inspection-sampling-and-holds.md`. `amendment-gs1-logistics-units.md` is **withdrawn** and is not reconciled.

### Supersessions

- **R1 (unique Carton ID per physical carton):** identity still exists for every carton in the database, derived from Pallet ID and position. The original Pallet ID/QR reference stays on each carton after any storage split. Physical carton labels are optional identification exceptions, never required just because the carton is stored separately.
- **R9 (labels):** payload remains the ID only. Label content comes from the database at print time.
- **R11:** unchanged: reservation names exact digital carton rows. **R12, R14:** superseded for pallet-based stock by the 2026-12-15 approved pallet workflow. Dispatch confirms the source pallet/tote or existing location identifier and exact reserved quantity; it does not require a representative carton QR.

### New requirements (R-PL, R-SP, R-LP, R-PP, R-IN)

- **Pallet identity:** every pallet has a unique, never-reused internal ID; one item and one lot per pallet; splits create child pallets; combines only for identical item and lot (R-PL-1 to R-PL-9).
- **Scan unit:** items default to `pallet` scan mode; items flagged `carton` keep per-carton scans (R-SP-1 to R-SP-3, R-SP-9).
- **Counts:** blind count at receiving; unwrap re-verifies counts (R-SP-10, R-SP-11).
- **Label printing:** labels print at the event only when an approved physical identifier is needed; reprints keep the ID and are logged; print failure does not roll back the event (R-LP-1 to R-LP-9).
- **Positions:** one active pallet per storage position, enforced by the database (R-PP-1 to R-PP-10).
- **Inspection:** one case per lot group; sampling takes one carton out without moving the pallet; whole-pallet hold only for pallet-wide problems (R-IN-1 to R-IN-9).
