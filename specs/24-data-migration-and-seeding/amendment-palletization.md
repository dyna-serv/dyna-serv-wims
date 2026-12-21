# Opening-Stock Palletization Amendment — Superseded Timing

Superseded for new migration work on 2026-12-22 by
[amendment-deferred-opening-palletization.md](amendment-deferred-opening-palletization.md).
Its source provenance, count, no-synthetic-WRR, and one-pallet-per-position
invariants remain relevant where they do not conflict with deferred timing.

Status: Approved 2026-12-17.

Each staged migration batch includes a **Palletize** review tab. It ties physical opening-stock counts and pallet manifests to source workbook rows before batch approval. It is separate from WRR receiving and creates no synthetic WRRs.

## Workflow

1. Resolve each opening balance to item, owner/model, item-scoped lot, exact active rack location, UOM/SPQ, and workbook source row.
2. Perform a physical count by item/lot/location. Show book quantity, counted quantity, unassigned quantity, and discrepancy status.
3. Build manifests for actual physical pallets. Each manifest can contain multiple item/lot rows; one source balance may span multiple pallets. Each Pallet ID has one location.
4. If a load needs several locations, split it into physical child pallets and conserve every row. Record loose, unresolved, or not-yet-counted stock explicitly; never invent a pallet to make totals match.
5. Issue and print one ID-only Pallet QR per physical pallet. Scan Pallet ID and location to verify the mapping. This is a migration mapping step, not a receiving transaction.
6. Reconcile workbook source totals, physical counts, pallet manifests, and item/lot/location balances. Unassigned quantities and unresolved variances block approval.
7. Approve and commit opening balances, pallet records/manifests, source links, and inventory transactions in one idempotent transaction. RLS and audit record actor, source, and resolution.

## Rules

- Pallet ID is server-generated, unique, never reused, and identifies the current live manifest. Its QR payload contains only that ID.
- Do not infer individual physical identities from aggregate counts. Preserve quantity and provenance without creating unobserved details.
- Migration-origin pallets link to batch/source rows, not synthetic WRR lines.
- Existing legacy scan artifacts remain historical only; no migration screen prints or accepts individual box identifiers.
- A migration timeout safely replays the original result; a failed batch cannot partially alter canonical stock.
