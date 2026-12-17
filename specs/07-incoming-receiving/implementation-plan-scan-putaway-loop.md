# Receiving Pallet Placement — Implementation Plan

Status: Approved
Updated: 2026-12-17 — pallet-only placement flow

This plan replaces the former carton-scan receiving loop. Receiving identifies
physical stock by Pallet ID and records its item/lot quantities in the pallet
manifest.

## Floor flow

1. Select the WRR and build one or more inbound pallets by item code, lot, and
   carton quantity. Mixed item/lot pallets are supported where the receiving
   contract allows them.
2. Print the ID-only Pallet QR on a 2 × 2 inch label, apply it to the pallet,
   and stage the pallet at the receiving bay.
3. Search or choose an active Storage location from the live-availability and
   capacity results. Locations do not have QR labels.
4. Scan the Pallet ID QR and confirm the location allocation. The server
   verifies the code against the staged pallet, revalidates location capacity,
   and commits all item/lot/location quantities atomically.
5. Repeat for each pallet in the WRR. Inventory and receiving ledger rows appear
   only after the server confirms the commit.

## Recovery and feedback

- Unknown, stale, or wrong Pallet ID: show an inline message; post no stock;
  scan or enter the ID again.
- Location unavailable or capacity changed: retain the draft; choose another
  eligible location and retry.
- Network unavailable: retain the uncommitted draft and require an online
  retry; do not queue a receipt or placement operation.
- Duplicate submission: return the idempotent committed result for that
  pallet, without posting a second receipt.
- Partial/mismatched quantities: keep the draft editable and route the
  discrepancy through the receiving supervisor disposition.

## Accessibility

Keep camera scanning optional alongside manual Pallet ID entry. Labels,
visible focus, keyboard operation, readable count fields, and screen-reader
announcements are required. Errors remain adjacent to the affected field and
describe the next action. Reviewed current Apple HIG Accessibility, Feedback,
Alerts, and Design Principles as accessible web guidance; no Apple-platform
conformance is claimed.
