# Approved Amendment — Step 4 pallet scan and continue

Status: **Approved 2026-12-17 — Product Owner request and standing second-approval convention.**

This amendment supersedes the Step 4 physical allocation recount and attestation
presentation in `amendment-storage-only-location-splits-2026-12-17.md`.

## Contract

- Step 2 remains the source of the pallet's item/lot/carton destination
  allocations. Step 3 prints one label for each original pallet.
- Step 4 shows a compact batch list with Pending, Verified, and Completed
  states, a Pallet ID QR scanner, and a Continue action after a matching scan.
- A matching QR is server-verified before the UI shows Verified. The scanner
  field clears after verification. Continue commits the current pallet; the
  next pending pallet opens with a fresh scanner field.
- After a matching scan, the panel shows only the pallet ordinal with its
  Verified state and a concise, readable summary of the saved storage
  locations. It omits the repeated scan instruction and duplicate success copy.
- Step 4 does not ask staff to scan locations, recount allocations, or repeat
  a general presence attestation. The server still validates saved allocation
  conservation, active Storage destinations, capacity, WRR/item eligibility,
  Pallet ID match, authorization, and idempotency before posting inventory.
- Expiry acknowledgement and reason remain required when the approved expiry
  policy requests them; that exception is shown only when the server requires
  it.
- Each pallet commit remains atomic. A failed or mismatched QR posts no
  inventory, and retrying a successful Continue cannot post twice.

## Required verification

- Browser/scanner checks cover matching and mismatched scans, cleared scanner
  input, status updates, Continue to the next pallet, and final completion.
- Server checks retain authorization, allocation conservation, capacity,
  expiry-policy, atomicity, and idempotency coverage.

## Sign-offs

- [x] Product Owner — User, explicit request in conversation, 2026-12-17.
- [x] Second approver — System standing auto-sign-off convention, 2026-12-17.
