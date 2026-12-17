# Receiving and Inventory Integration + Mobile Refinement

**Status: Approved**  
**Approval:** Product Owner and second approver confirmed by the user on 2026-12-17.  
**Scope:** Receiving confirmation, shared inventory traceability, and responsive refinements to existing Receiving and Inventory surfaces.

## Requirements

1. Receiving placement remains atomic and idempotent. A successful confirmation creates one original pallet and QR, its conserved item/lot manifest, digital carton identities, location allocations, lot balances, receiving transactions, and pallet history in one transaction. A failed confirmation posts none of these records and retains the scanned pallet ID for retry.
2. Step 2 must reject a storage position already assigned to an active single-location pallet or another staged single-location pallet. Split-location pallets retain one original pallet identity and share capacity according to combined CBM.
3. Stock View retains the item and lot register and exposes traceability as Item → Lot → Original Pallet → Location → Digital Cartons. Existing balance calculations remain authoritative and unchanged.
4. Pallet Monitoring remains the primary pallet traceability workspace and offers compact gallery and table views, search, quantity states, locations, and a path to the original QR and movement history.
5. Receiving UI refinements preserve the approved four-step workflow, validations, camera/hardware scanning, and existing business rules. Use the established navy tokens, concise copy, mobile-first layout, safe wrapping, accessible status, and consistent action sizing. Do not rebuild the existing pallet-building, allocation, QR, or scan flows without a demonstrated defect.
6. Add targeted tests for Receiving-to-Inventory traceability and commit failure/retry behavior. Check type, lint, tests, build, and viewport behavior where the environment permits.

## Design review

Reviewed Apple Human Interface Guidelines for Layout, Accessibility, Buttons, Inputs, Feedback, and Navigation and Search on 2026-12-17, alongside `specs/00-steering/ui-ux-design-plan.md` and the repository `ui-ux-pro-max` skill. Applied relevant web principles: clear current/completed/pending state, semantic and announced errors, keyboard-operable controls, visible focus, readable hierarchy, safe wrapping, and responsive layouts. Apple guidance informs the review; this web interface does not claim Apple-platform conformance.

## Data contract

`inventory_units.pallet_ref`, `lot_id`, and `location_id` remain the authoritative carton-level traceability source. Pallet manifests and allocation records provide original receipt context; they must not be counted as an additional inventory ledger. Pallet IDs are never replaced when cartons are split across locations or moved into a current handling unit.

## Verification note

Migrations `0132_storage_only_pallet_allocations.sql` and `0133_allow_multi_location_pallet_commit.sql` are required anywhere split-location pallets are committed. Migration `0134_receiving_putaway_allocation_update_policy.sql` also grants receiving-confirm users the narrowly scoped `qty`/`updated_at` update path needed when another pallet adds cartons to an existing WRR line/location aggregate. The development database had 0132/0133 but lacked that update policy. Confirm the target development/staging database has all three migrations before relying on split-location commits.

Real-database rollback verification on 2026-12-18 replayed the failed staged pallet through the application commit transaction and forced deferred constraints before rolling back. The transaction completed successfully after applying 0134 and passing JSON objects (not JSON-encoded strings) to the JSONB event, expiry, and idempotency fields. No inventory was posted during this verification; the staged pallet remains available for the operator to confirm.
