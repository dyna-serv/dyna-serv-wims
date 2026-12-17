# Barcode & QR Integration — Requirements

Status: Approved
Updated: 2026-12-17 — Product Owner pallet-only amendment

## 1. Scope

This feature provides accessible camera scanning and ID-only Pallet ID label
generation for warehouse workflows. The QR payload is a Pallet ID resolved by
an authorized server query; item, lot, location, and quantity values are never
trusted from the QR payload. Lot QR tooling remains a distinct feature for
lot-level identification.

## 2. Scan surfaces

1. Receiving prints and applies the Pallet ID label, scans the Pallet ID, then
   assigns item/lot quantities to one or more active Storage locations from
   the live-availability list. There is no physical carton or location ID scan.
2. Picking uses the reserved FIFO/FEFO quantity checklist and does not require
   scanning. The operator confirms the listed location and enters actual
   quantities.
3. Dispatch scans each outbound Pallet ID against its frozen manifest, then
   attests to the manifest's item/lot counts and condition.
4. Camera, handheld scanner, and manual text entry SHALL be supported where
   the workflow accepts a Pallet ID. Scans SHALL be scoped to the current
   authorized operation and reject unknown, stale, cross-list, or duplicate
   identifiers with a clear recovery action.

## 3. Label format and print behavior

1. A generated pallet label SHALL encode only the server-issued Pallet ID and
   display that same identifier as readable text.
2. Pallet labels SHALL print on 2 × 2 inch media with a 2 × 2 inch page and no
   surrounding paper margin.
3. Reprinting SHALL retain the Pallet ID and record the actor, time, and
   reason when required by the owning workflow.
4. Failed printing SHALL not create a second pallet or change inventory.

## 4. Scanner accessibility and feedback

1. The scan control SHALL name its purpose, show permission and camera errors
   beside the control, and provide a keyboard-entry fallback.
2. Decoded values SHALL be announced to assistive technology. The operator
   SHALL see a persistent result tied to the current Pallet ID, not feedback
   conveyed only by sound or color.
3. Repeated camera frames for the same ID SHALL be deduplicated while an
   operation is processing.
4. Interrupting confirmation is reserved for consequential decisions. A
   successful scan message SHALL describe only the server-confirmed result and
   the next useful action.

## 5. Supported formats

1. Pallet ID scans use QR.
2. The supplier-initiated inbound pre-label workflow in Spec 22 may decode its
   scoped Code 128 `WAN:<uuid>` value. This exception SHALL remain isolated to
   that workflow and SHALL not be accepted as a Pallet ID.

## 6. Acceptance criteria

- Receiving scans the expected Pallet ID before choosing locations and commits
  only after all item/lot quantity allocations and physical placement are
  confirmed.
- Picking can be completed with manual quantity entry and no scan requirement.
- Dispatch accepts only the outbound Pallet ID linked to the pick list's
  frozen manifest and blocks mismatches.
- The label and paper output measure 2 × 2 inches.
- Camera permission denial, unavailable camera, invalid QR, and scanner
  failure all leave an accessible manual-entry path.
- Reviewed current Apple HIG Accessibility, Feedback, Alerts, and Design
  Principles guidance and applied relevant accessible web patterns without
  claiming Apple-platform conformance.

## Sign-off

- Existing Spec 18 approval remains in force.
- Product Owner pallet-only amendment: User, 2026-12-17.
- Second sign-off: System standing approval convention, 2026-12-17.
