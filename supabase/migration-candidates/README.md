# Migration candidates

`20261221163000_outbound_source_discrepancies.sql` is candidate DDL for the
approved exact source-pallet discrepancy workflow. The exact pallet case,
recount, independent approval, dispatch block, and narrow no-stock-change
false-alarm resolver are wired in the current worktree. The DDL replays against
a disposable clone of the existing local `wims_test` schema. That is not a
canonical full-chain replay: a fresh replay still lacks its `user_profiles`
baseline. Damaged-to-Inspection, atomic FIFO/FEFO replacement, reservation
reconciliation, replacement manifest/verification, and realistic RLS,
concurrency, rollback, and conservation tests remain incomplete. Keep this file
outside `supabase/migrations/`; do not apply it to production until those gates
and the source-map/full-ledger execution plan are resolved.

The active damage-isolation migration also conflicts with the approved Spec 11
amendment: it requires a child Pallet ID on every outbound Inspection case,
while the approved contract permits one only for a physical pallet split. Any
resolution must preserve the original Pallet ID for an intact whole-pallet move.
The approved count contract is cumulative good/damaged/missing whole cartons
summing to reserved cartons; good includes already-picked and remaining-good,
with picked tracked as a sub-count.
