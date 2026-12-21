# Pallet-Only Physical Identity Amendment

**Status:** Approved for implementation by the Product Owner, 2026-12-17.

This amendment establishes the physical identity contract for warehouse handling and supersedes previous per-carton identification requirements. The only physical QR label issued by WIMS is an ID-only Pallet QR. Individual cartons/boxes receive no WIMS-generated identity, label, QR payload, or scan step. Existing digital quantity rows and historic records may remain inaccessible to operators when needed to preserve accounting and audit history.

## Identity and storage rules

- A pallet has a unique, server-issued, never-reused Pallet ID. The QR payload is that ID only; item, lot, location, quantity, and source data load from the current server record.
- A pallet manifest contains item, item-scoped lot, base quantity, carton count, source WRR or migration row, and quantity conversion snapshot.
- One physical pallet occupies one location. If contents must be stored or picked separately, create independently handled child/outbound pallets with new IDs and conserved manifest quantities.
- Whole-pallet movement preserves its Pallet ID. Reprints preserve the same ID and append actor/time audit events.
- Internal per-carton accounting rows, if retained, are server-only and never appear in user interfaces, documents, QR payloads, or warehouse scan acceptance.

## Pick and dispatch identity

- Pick demand remains keyed for users by the frozen customer item code.
- Allocation is FIFO/FEFO lot → location pick sequence → source Pallet ID → quantity. Repeated lot text is separated by item-scoped `lot_id`.
- At each pick stop, staff scan the source location and Pallet ID, confirm the allocated item/lot, and record actual quantity taken. Partial remainder stays on the source pallet unless physically moved to a child/outbound pallet.
- Outbound pallet manifests link each picked item/lot quantity to the demand line and source allocation. Dispatch scans each outbound Pallet ID and validates every manifest row before one atomic, idempotent inventory commit.
- Short, damaged, stale, duplicate, wrong-source, or mismatched rows are recorded with actor/reason and do not decrement inventory. Unresolved demand blocks dispatch; approved alternate sources must be exact and revalidated.

## Migration and audit

Opening-stock palletization belongs inside each migration batch. Link every pallet manifest to its source workbook row and physical count; never create fictional WRRs or infer physical IDs from aggregate quantities. Unresolved or unassigned amounts block approval unless explicitly resolved by the authorized exception workflow.

Append immutable events for receiving, split, move, pick, dispatch, inspection, count, reprint, and reconciliation. Corrections add reversal or adjustment records; do not overwrite prior transactions. Historical decision and audit records remain historical and are not active behavior contracts.

## Approval and delivery

The approved end-to-end workflow, screen flow, and edge-case outcomes are recorded in [Pallet-Only Warehouse Workflow and Screen Flow](pallet-only-warehouse-workflow-screen-ux-proposal-2026-12-17.md) and [Spec 23 requirements](../23-carton-level-traceability/requirements.md). Reconcile the active requirements/design/tasks for Specs 01, 03, 07, 08, 10, 11, 18, 23, 24, and 26 before considering implementation complete. Migration 0131 is reserved for pallet source allocations and outbound manifests; real PostgreSQL/RLS validation is required before hosted deployment.
