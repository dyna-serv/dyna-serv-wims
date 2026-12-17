# Barcode & QR Integration — Design

Status: Approved
Updated: 2026-12-17 — Product Owner pallet-only amendment

## Scanner component

`MobileQRScanner` is a workflow-scoped camera input. Its caller owns the
expected Pallet ID, authorization context, and server action. A decode fills
the current Pallet ID field; the server action performs the authoritative
membership and state check. The component supports keyboard/scanner input as a
fallback when camera access is unavailable.

Camera frames do not commit stock. They only supply the ID to the corresponding
server command. Server-confirmed outcomes are shown in context with an
accessible status announcement. Invalid, repeated, cross-list, or unavailable
IDs remain recoverable through a clear inline message.

## Workflow integration

- **Receiving placement:** operator chooses a storage location from current
  location availability, scans the pallet's QR, and confirms the placement.
  The location itself is selected from the screen and is not scanned.
- **Picking:** no scanner is mounted in the pick checklist. The operator
  verifies the listed location visually and records quantities manually.
- **Dispatch:** each outbound manifest has its own Pallet ID, 2 × 2 inch label,
  scan field, and physical item/lot count form. The scan must resolve to that
  manifest and pick list before observations can be recorded.
- **Lot QR:** existing lot-level codes remain separate and do not replace the
  Pallet ID identity.
- **Supplier advance notice:** the narrow `WAN:<uuid>` Code 128 exception stays
  within the Spec 22 workflow.

## Print layout

Render the ID-only QR and human-readable Pallet ID inside a 50 mm × 50 mm
label. Print CSS sets the page to that size with zero margins and hides all
non-label content. The label is generated from the server-issued Pallet ID;
the printed QR does not contain item/lot details or quantities.

## Accessibility and guidance

Keep the scan field labeled and keyboard reachable, preserve a visible focus
indicator, describe camera permission state in text, and announce only
server-confirmed results. Use inline feedback for recoverable errors and
interrupting alerts for consequential decisions. Reviewed Apple HIG
Accessibility, Feedback, Alerts, and Design Principles as accessible web
guidance; this does not claim Apple-platform conformance.
