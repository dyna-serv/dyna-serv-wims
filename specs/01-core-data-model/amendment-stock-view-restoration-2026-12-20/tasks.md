# Tasks — Stock View Restoration and Pallet Monitoring Tab

Status: Approved

## Approval

- Product Owner: User, request dated 2026-12-20.
- Second approver: System; existing separate-tab Master Inventory implementation sign-off from 2026-12-18 reinstated by the user's 2026-12-20 request.

## Implementation tasks

- [x] Restore compact item → lot → carton Stock View; remove the nested pallet grouping and preserve existing filters and values.
- [x] Add the Pallet Monitoring sibling tab with compact searchable expandable table.
- [x] Show unique pallet totals, mixed item/lot contents, carton allocations, locations, reservations, and recorded movements using existing records.
- [x] Preserve legacy unassigned stock in the existing Stock View and use existing pallet/inventory records without adding balance records.
- [x] Verify responsive table layout, native keyboard-operable disclosure controls, and the `inventory.read` page gate with focused UI/type checks.
- [ ] Verify reconciliation across the live inventory read paths against a disposable PostgreSQL database. Unit tests and query-shape tests pass; no disposable database is configured in this workspace, and the configured runtime database must not be used for this check.
