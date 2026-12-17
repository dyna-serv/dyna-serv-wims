# Barcode & QR Integration — Tasks

Status: Approved
Updated: 2026-12-17 — Product Owner pallet-only amendment

## Pallet-only implementation

- [x] Use server-issued Pallet IDs as physical handling-unit identifiers.
- [x] Remove new physical unit-label generation from receiving/migration
      application paths.
- [x] Print/apply and scan the Pallet ID before selecting its live Storage destinations.
- [x] Keep picking scan-free; record source location and actual quantities.
- [x] Scan each outbound Pallet ID against its frozen dispatch manifest.
- [x] Print/reprint the ID-only Pallet QR on a 2 × 2 inch label and 2 × 2 inch
      paper.
- [x] Provide camera and manual entry paths for Pallet ID scanning.
- [x] Record accessible server-confirmed scan status and recoverable inline
      errors.

## Remaining verification

- [ ] Validate Pallet ID printing dimensions on the supported mobile browsers
      and warehouse printers.
- [ ] Verify camera permission denial and manual scanner fallback on target
      devices.
- [ ] Verify scan membership, retry behavior, RLS, and duplicate handling
      against real PostgreSQL before migration deployment.
- [ ] Complete mobile accessibility review for receiving and dispatch.

## Sign-off

- Existing Spec 18 approval remains in force.
- Product Owner pallet-only amendment: User, 2026-12-17.
- Second sign-off: System standing approval convention, 2026-12-17.
