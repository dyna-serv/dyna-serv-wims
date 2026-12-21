# Amendment — Deferred Opening-Stock Palletization

Status: Approved 2026-12-22

This amendment supersedes the pre-commit pallet building and atomic pallet
commit requirements in `amendment-palletization.md`. Migration may be committed
after item, lot, quantity, organization/model, and storage position have been
reviewed. Building and printing physical pallets is a separate optional
follow-up task.

## Approved workflow

1. During migration review, resolve each opening row to its item, organization,
   model, lot, quantity, exact active storage position, and source row. Confirm
   the physical opening count and resolve any variance before migration commit.
2. Commit the opening balances and location assignments with the migration
   batch. Show these quantities in inventory with a clear **Palletization
   pending** state. Pending quantities count toward on-hand inventory, but are
   unavailable for picking, transfer, dispatch, or other pallet-based stock
   operations.
3. After commit, the Pallet Builder lists pending quantities grouped by exact
   storage position. It may preselect the rows expected at that position, but
   the grouping is a suggestion, not evidence that the rows share one physical
   pallet.
4. Staff choose an exact storage position, generate a new Pallet ID, and search
   and add item/lot quantities already mapped to that position. A position can
   contain at most one active pallet. Unselected source rows stay pending for a
   later build.
5. Building requires staff confirmation of the physical contents and location.
   The system then creates the pallet manifest and allocations, prints its ID
   label, and makes only the confirmed quantity available. Remaining pending
   quantities stay visible and unavailable.

## Invariants

- Migration commit is idempotent and does not require a pallet ID, manifest,
  pallet scan, or print job.
- Pending stock is represented in inventory totals and identified by its
  pending state, but allocation and physical operations fail closed until the
  relevant quantity has a confirmed active pallet allocation.
- Do not infer one physical pallet from a rack/bay label or aggregate stock
  rows. Search/grouping can propose contents; only an explicit staff build
  confirms a pallet.
- One active pallet occupies one exact storage position. A physical split
  requires separate pallet IDs and quantity conservation.
- Migration source rows, batch, organization, item, lot, location, and
  quantities remain traceable after palletization.
- Label printing is a recoverable follow-up to the confirmed server-side
  pallet build; failed printing does not undo the pallet build.

## Sign-off

- Technical Lead: User / System, 2026-12-22
- Product/Operations Lead: User, 2026-12-22
