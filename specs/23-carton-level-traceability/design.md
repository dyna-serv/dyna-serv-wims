# Pallet and Lot Traceability — Design

Status: Approved
Updated: 2026-12-17 — Product Owner pallet-only amendment

## Domain model

- `pallets` owns the unique Pallet ID and handling-unit lifecycle.
- `pallet_contents` represents each item-scoped lot quantity on a pallet.
- `pallet_location_allocations` represents the quantity and carton count at
  each storage location for that pallet content.
- `lots` and `lot_location_balances` remain the authoritative lot and stock
  quantity records. The pallet tables provide traceable physical grouping and
  do not create a second inventory ledger.
- `pallet_events` records receiving, placement, split, combine, pick,
  outbound-manifest, verification, and dispatch events with actor, timestamp,
  reason, and linked transaction identifiers.

## Identity and labels

The Pallet ID QR encodes only the Pallet ID. Labels are 2 × 2 inches and print
on 2 × 2 inch media with no page margins. A reprint keeps the same identifier
and writes an audit event. Lot QR tooling remains its own lot identity feature.

Locations are selected from the active searchable location list. No physical
location label is part of the workflow.

## Workflow ownership

- Spec 07 creates inbound Pallet IDs, pallet contents, location allocations,
  receiving events, and the placement confirmation.
- Spec 08 reserves FIFO/FEFO stock, records source-pallet quantity picks,
  creates outbound manifests, scans outbound Pallet IDs, records physical
  attestation, and commits dispatch.
- Spec 11 records inspection sampling/holds and pallet lineage.
- Spec 24 imports aggregate turnover quantities; a separate palletization
  step assigns Pallet IDs after import review and commit.

## Quantity conservation and audit

Each command locks the affected pallet, contents, location allocations, and
balances. It validates item, item-scoped lot, SPQ, and available quantity
before writing. Source and destination quantities are updated in the same
transaction as pallet events and inventory transactions. Events and frozen
outbound manifests are append-only evidence; corrections use a new linked
event or compensating transaction.

## Mobile and accessibility

Screens use the approved floor design system with touch-first controls, large
numeric fields, keyboard support, labels, visible focus, screen-reader status
announcements, and inline actionable errors. The route plan is advisory and
does not block work completed in a different order. Reviewed Apple HIG
Accessibility, Layout, Feedback, Alerts, and Design Principles as accessible
web guidance; this is not a claim of Apple-platform conformance.
