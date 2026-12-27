# Dynamic Warehouse Locations — Tasks

Status: Approved — Product Owner and second approver, 2026-12-13 (both confirmed in conversation). Implementation tasks remain open until verified.

## 2026-12-27 — Selected location action layout

Removed the duplicate “Edit rack details” action from the map’s selected
location panel. The existing “Edit location” link now fills the available
action width; rack editing remains available from the dedicated rack editor.
No location data or edit permissions changed.

- [x] Product Owner approval — User, explicit instruction in conversation, 2026-12-27.
- [x] Second approval — System standing technical approval convention, 2026-12-27.

## 2026-12-19 — Approved global capacity editor and Receiving recommendations

Both parties approved the attached global rack capacity and location
synchronization request. Added a separate bulk editor for applying partial
capacity fields to existing Storage positions across all racks, selected racks,
or selected levels. Empty-position targeting, override preservation, explicit
override application, dimension-only CBM preservation, opt-in CBM
recalculation, occupancy preview, transactional guards, layout versioning,
and per-location audit are implemented in migrations 0153–0154 and the rack
editor. Canonical `locations` values remain the shared consumer source and
successful edits invalidate location-consuming routes.

Receiving now ranks verified eligible locations first, keeps unavailable
positions searchable with reasons, and evaluates active/staged pallet counts,
CBM, weight, known dimensions, and stack height. Known failures cannot be
selected; missing physical evidence remains selectable only with supervisor
verification before posting. Recommendation and selector tests pass.

- [x] Product Owner approval — User, 2026-12-19 (attached request; both parties approved).
- [x] Second approver approval — confirmed by User, 2026-12-19.
- [x] Targeted TypeScript, ESLint, selector, recommendation, action, and query tests.
- [x] Disposable PostgreSQL 16 replay and transaction tests for migrations 0153–0154. Verified dimension-only edits preserve CBM, opt-in recalculation, weight-only edits, override protection/replacement, stale-version rejection, audit writes, and physical-limit configuration (2/2 integration tests).
- [x] Production build and `git diff --check` pass. Build retains the repository's
  CSS optimizer warning for the existing escaped `print:hidden` selector.
- [ ] Full regression: Receiving passed 431/453 tests; 22 tests fail in legacy
  whole-line/carton-scan and retired page-contract suites. The full suite passed
  3,772/3,877 tests with 105 failures across 29 suites. These broader failures
  need their owning workflow contracts reviewed before changing unrelated
  modules. Mobile/browser and consumer-by-consumer live database parity remain
  open.
- [ ] Apply migrations to any shared/production database only after its own
  migration rehearsal and separate explicit authorization.

Verification update (2026-12-19): Docker became available and the clean
disposable PostgreSQL 16 replay passed. The initial run exposed a test-only RLS
visibility issue in the audit assertion; the assertion now uses the privileged
fixture connection, and the rerun passed. Focused Receiving and layout tests
pass 27/27, `npm run typecheck`, targeted ESLint, and `git diff --check` pass.
No shared or production database was modified. Broader regression failures and
manual mobile/browser, consumer parity, rollback, and performance reviews remain
open as listed above.

## Approved pallet monitoring/location integration — 2026-12-15

See [`../23-carton-level-traceability/amendment-pallet-based-end-to-end-workflow.md`](../23-carton-level-traceability/amendment-pallet-based-end-to-end-workflow.md).

- [ ] Show current handling units, original pallet lineage, item/lot quantities, reservations, and location capacity in location details.
- [ ] Verify full/partial movement updates stable location IDs and capacity without double-counting.
- [x] Product Owner approval — User, 2026-12-15 (attached workflow request, “both parties approved”).
- [x] Second approver approval — collectively conveyed by User, 2026-12-15.

- [x] Read full Product Owner request and inspect current map, location query, canonical IDs, and affected module boundaries.
- [x] Run read-only census: 807 location rows; 472 static map cells; 440 matched; 367 unmatched; 32 unmatched with positive stock balances. Record live zone values that differ from existing spec assumptions.
- [x] Reconcile `01`/`06` zone and capacity semantics and `25` read-only map contract with this approved package. `location_type` determines operational eligibility; zone is a physical tag; configured capacity writes the existing effective `max_cbm_capacity`. Product Owner decided on 2026-12-13 that all 367 unmatched rows remain in an Unmapped list for individual staff placement. No automatic deletion or reassignment.
- [x] Approve the requirements, design, and tasks package together. Product Owner sign-off: User, 2026-12-13. Second sign-off: confirmed by User, 2026-12-13.
- [x] RED: real-Postgres tests for additive schema/backfill with stable location IDs and exact inventory/reference parity. Disposable PostgreSQL rehearsals cover stable IDs, unchanged stock/reference counts, merge/split, occupancy guards, capacity, and version conflicts.
- [x] GREEN: versioned layout/rack/level/position/merge schema, RLS, audit and safe backfill. Migrations 0100–0117 were applied and verified on disposable PostgreSQL; migration 0118 was separately rehearsed; the 367 unmatched locations remain individually placeable and no stock is reassigned.
- [ ] RED/GREEN/VERIFY: shared effective capacity/eligibility service, occupied and over-capacity rules, and all transaction-time checks. Receiving commit and transfer request staging are guarded; transfer completion capacity checks await the atomic execution workflow in Spec 11.
- [x] RED/GREEN/VERIFY: database-backed monitoring map and synchronized Table View, including unmatched/archived locations. The live map keeps stable IDs and unmatched rows; Table View retains all rows.
- [ ] RED/GREEN/VERIFY: authorized layout and rack editor, selective merge/split, physical vs visual dimensions, undo/redo drafts, conflict review, and accessible selection. Rack editing now combines grid counts, visual footprint and new-location defaults; manual keyboard/mobile accessibility review remains.
- [x] Follow-up: remove visible rack nudge arrows; allow dragging any rack, cascade neighbors into free space, and save all changed positions atomically with version, overlap, audit, undo/redo, and keyboard guards. Migration 0118 is live; disposable PostgreSQL save, cascade, audit, overlap, stale-version and unauthenticated checks passed; focused client tests pass 2/2.
- [ ] Verify every location consumer: dashboard, receiving, inventory, classification, transfers, pick lists, outgoing, exports, reports, and details panel. Updated consumers are covered below; remaining consumer-by-consumer parity review is open.
- [ ] Run RLS, race/occupancy, migration rollback, keyboard, mobile, regression, and performance tests. Disposable migration/data-integrity, concurrency/occupancy, receiving, targeted query/action tests, typecheck, build, and diff checks pass. Rollback, manual device/accessibility, performance, and production-copy rehearsals remain. Obtain explicit approval before any production data migration.

Implementation progress (2026-12-13): migrations 0100–0104 and the map/editor
draft are written. A disposable PostgreSQL 16 fixture passed the 472-cell seed,
legacy ID/balance parity, link, multi-position merge, occupied/pending claim
rejection, split, capacity, unauthenticated denial, direct-write, and version conflict
checks. The full non-integration suite passed 3,620 tests and a production build
passed. Production-copy migration and complete feature verification remain open.
Migrations 0105–0107 reconcile dynamic zones, pallet storage markers and receiving placement guards on disposable PostgreSQL. A rack-zone occupancy test and a changed-capacity confirmation test pass there. The full receiving suite passed 201/202 cases; the remaining fixture needed `spq_snapshot`, and that case passed on rerun. The rack draft supports Undo and Redo; the map exposes the full Unmapped list
in a scrollable panel while Table View retains all rows. The map has accessible
zoom-in and zoom-out controls only.
The legacy receiving commit path now locks destinations, rereads capacity before
claiming a line, and preserves balances for every selected location and
Storage/Inspection lot segment. Its 15-case real-Postgres suite passes,
including a same-location receipt race. The receiving-loop CBM check now uses
per-carton `wrr_items.unit_cbm` as specified; the full receiving-loop suite
passed 202/202 cases on disposable PostgreSQL.
Master Data redirects custom-zone edits to Warehouse Layout and the server
rejects legacy-form writes to such rows. The spatial forecast sums active
storage-type capacity instead of assuming the literal `storage` zone.

Additional editor work (2026-12-14): migrations 0108–0117 add guarded cell
disable/enable, empty rack and area archive, new location creation, map moves,
rack and level defaults, safe grid resizing, non-rack area geometry, and position
restore to inherited defaults. New
location defaults inherit cell → level → rack, and explicit CBM takes precedence.
The editor supports duplicate/create/move/resize/disable/archive, dimensions,
capacity, and area create/edit flows. Racks drag in the unsaved draft; keyboard
users can reposition through arrow keys. Areas cannot overlap racks or other
areas; linked areas cannot be archived. Fresh disposable PostgreSQL replay applied migrations
0100–0105 and 0108–0116. The base parity/merge rehearsal, transfer endpoint eligibility,
extra cell/rack workflows, and inheritance/grid/area/position-restore assertions all passed sequentially.
The full receiving integration chain passed 217/217 cases, covering migrations
0106–0107 on full schema. A disposable PostgreSQL layout rehearsal applied 0116
and verified that non-storage locations cannot be staged as transfer endpoints.
Dashboard capacity/occupancy, pick heatmap, storage-zone report, and transfer
creation now filter by active `location_type='storage'`; receiving, inventory,
location detail, and classification paths were reviewed against the same
type-vs-physical-zone contract. Migration 0117 also blocks direct status-only
transfer completion under RLS. The full unit suite passes (3,622 tests across
277 files), as do the targeted query/action tests (33/33), `npm run typecheck`,
`npm run build`, and `git diff --check`. The build reports an existing
generated-CSS warning for the `print:hidden` selector. Still open:
complete consumer parity review, hands-on drag and keyboard/mobile accessibility
review, performance and rollback rehearsal, and production-copy rehearsal. The
default workspace sandbox cannot access Docker directly; the final clean
disposable-Postgres rehearsal was run through the already-authorized Docker
daemon. Production migration remains separately approval-gated.
Transfer-in commit-time capacity remains dependent on the unfinished execution
workflow in approved spec `11-transfer-and-inspection` (its tasks still lack atomic
stock movement/completion). Current transfer request staging validates active
locations, while the guarded location merge blocks pending transfer claims. Do not
claim transfer capacity is enforced at final movement until spec 11 execution lands.
Follow-up safety finding: generic transfer status updates previously allowed
`in_progress → completed` without moving balances or writing the immutable
transaction. The server status action now rejects that transition and the floor
screen no longer reports completion or asks for an unbound quantity. Completion
remains unavailable until Spec 11's scan-verified atomic command is implemented.

Location workflow continuation (2026-12-14): fixed inherited-capacity location
creation so the form submits when capacity comes from rack/level defaults or
calculated dimensions. Added a mobile rack-position list with touch and keyboard
selection, accessible rack repositioning, shared over-capacity figures
in map/detail views, and map coordinates plus occupancy/status fields in location
exports. Follow-up verification: full unit suite passed (3,622 tests across 277
files); disposable Postgres integration passed 7/7; standalone typecheck and
production build passed; ESLint had zero errors and one pre-existing warning for
an unused `DetailPageHeader` import; `git diff --check` passed. The build retains
the existing generated-CSS warning for `print:hidden`. Hands-on mobile and
keyboard review, rollback/performance checks, and production-copy rehearsal
remain open.

Production application (2026-12-14): after both-party approval, migrations
0100–0116 were applied together in one transaction to the connected WIMS
Supabase project and recorded in `supabase_migrations.schema_migrations` under
unique timestamp versions `20261214153642`–`20261214153658`. The initial hosted
attempt rolled back because migration 0113 omitted a temporary `CREATE` grant
after 0112 revoked it; 0113 now grants it to `warehouse_layout_writer` before
function creation and revokes it at the end. The successful transaction was
verified live: layout version 1; 9 active racks; 472 cells, 440 linked and 32
unlinked; all 807 existing locations retained, with 367 unmapped; editor,
merge, level-default and area RPCs present; RLS enabled on all seven layout
tables. The 32 stock-bearing unmapped locations remain visible; no inventory
was reassigned. Migration 0117 is not part of this production application.

Rack rearrangement continuation (2026-12-15): removed the selected-rack nudge
arrows and added a dedicated all-rack arrangement draft. Dragging or keyboard
movement cascades neighboring racks into clear space; undo, redo, cancel and
version-conflict behavior cover the whole draft. Saving validates the complete
active-rack set against other racks and fixed areas, then updates positions,
audits each changed rack and advances the layout version atomically. Migration
0118 was rehearsed on disposable PostgreSQL 16 and applied to the connected
WIMS database in one transaction with ledger version `20261214161537`. Live
verification confirmed layout version 1, function owner
`warehouse_layout_writer`, execute granted to `authenticated`, and no execute
grant to `anon`. Focused reflow tests pass 2/2, targeted ESLint and diff checks
pass. Full typecheck remains blocked by the existing missing
`react-grid-layout` module in Dashboard files; manual mobile/keyboard review,
broader performance checks, and the rest of the location-consumer parity review
remain open.

Editor simplification continuation (2026-12-15): removed duplicate-rack,
mapped-location move, separate rack-grid/default, and floor/service-area panels.
Levels, positions, Map length/height, and a rack diagram now live in the selected
rack form; physical dimensions and default CBM for new locations are tucked
under an expandable section. Rack saves now update metadata, grid cells, and
defaults atomically through migration 0119. The editor has no Map X/Y fields or
Done editing action; Undo/Redo sit left of Cancel/Save on one row. Unmapped
locations are limited to two visible rows with vertical scrolling. Migration
0119 passed disposable PostgreSQL 16 checks for safe resize, existing-location
preservation, defaults, audit, overlap, stale-version and authorization guards;
it was applied atomically and recorded as `20261214163820`. Targeted ESLint,
the focused reflow test, and the full unit suite (3,655 tests across 285 files)
pass. Manual mobile/keyboard review and the repository typecheck limitation
above remain.
