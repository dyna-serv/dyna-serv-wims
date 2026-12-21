# Production migration source map — 2026-12-21

Project: `umyvanbqxwoebvgcxjep`

This is a read-only reconciliation of the live Supabase migration ledger
against the local SQL filenames. Supabase records migration version and name,
not a source checksum. A filename match therefore identifies a candidate source
but does not prove byte-for-byte equality unless the local filename includes
the exact production version prefix and name. Do not use this map as permission
to run `supabase db push`.

| Production version | Production name | Local candidate | Match |
| --- | --- | --- | --- |
| 0130 | personal_reminders | 0130_personal_reminders.sql | version+name |
| 0131 | mixed_pallet_storage_location_type | 0131_mixed_pallet_storage_location_type.sql | version+name |
| 0132 | storage_only_pallet_allocations | 0132_storage_only_pallet_allocations.sql | version+name |
| 0133 | allow_multi_location_pallet_commit | 0133_allow_multi_location_pallet_commit.sql | version+name |
| 0134 | pallet_pick_dispatch | 0134_pallet_pick_dispatch.sql | version+name |
| 0135 | migration_turnover_palletization | 0135_migration_turnover_palletization.sql | version+name |
| 0136 | pallet_allocation_dispatch_ledger | 0136_pallet_allocation_dispatch_ledger.sql | version+name |
| 0137 | receiving_putaway_allocation_update_policy | 0137_receiving_putaway_allocation_update_policy.sql | version+name |
| 0138 | internal_digital_carton_identity | 0138_internal_digital_carton_identity.sql | version+name |
| 0139 | receiving_unit_index_allocator | 0139_receiving_unit_index_allocator.sql | version+name |
| 0140 | receiving_commit_retry_visibility | 0140_receiving_commit_retry_visibility.sql | version+name |
| 0141 | policy_documents_and_acceptances | 0141_policy_documents_and_acceptances.sql | version+name |
| 0142 | sanitized_system_health_snapshots | 0142_sanitized_system_health_snapshots.sql | version+name |
| 0143 | assistant_knowledge_vectors | 0143_assistant_knowledge_vectors.sql | version+name |
| 0144 | harden_assistant_vector_rpc_acl | 0144_harden_assistant_vector_rpc_acl.sql | version+name |
| 0145 | grant_internal_rpc_execution | 0145_grant_internal_rpc_execution.sql | version+name |
| 0146 | shared_storage_position_capacity | 0146_shared_storage_position_capacity.sql | version+name |
| 0147 | receiving_pallet_commit_order | 0147_receiving_pallet_commit_order.sql | version+name |
| 0148 | allow_pending_pallets_during_capacity_configuration | 0148_allow_pending_pallets_during_capacity_configuration.sql | version+name |
| 0150 | warehouse_layout_identity_helper | 0150_warehouse_layout_identity_helper.sql | version+name |
| 0151 | receiving_pending_fit_reservation | 0151_receiving_pending_fit_reservation.sql | version+name |
| 0152 | receiving_fit_approval | 0152_receiving_fit_approval.sql | version+name |
| 0156 | receiving_capacity_only_placement | 0156_receiving_capacity_only_placement.sql | version+name |
| 0157 | receiving_initial_handling_unit_location | 0157_receiving_initial_handling_unit_location.sql | version+name |
| 0158 | historical_import_provenance | 0158_historical_import_provenance.sql | version+name |
| 0159 | opening_stock_palletization | 0159_opening_stock_palletization.sql | version+name |
| 0160 | pallet_pick_dispatch | 0160_pallet_pick_dispatch.sql | version+name |
| 20261213150443 | 0101_repair_settings_capabilities_and_profile_password_timestamp | 0101_repair_settings_capabilities_and_profile_password_timestamp.sql | name-only |
| 20261213153336 | 0081_receiving_line_loop | 0081_receiving_line_loop.sql | name-only |
| 20261213153444 | 0100_mixed_pallet_receiving | 0100_mixed_pallet_receiving.sql | name-only |
| 20261214153642 | 0100_dynamic_warehouse_layout_foundation | 0100_dynamic_warehouse_layout_foundation.sql | name-only |
| 20261214153643 | 0101_save_warehouse_rack | 0101_save_warehouse_rack.sql | name-only |
| 20261214153644 | 0102_link_existing_location_to_map | 0102_link_existing_location_to_map.sql | name-only |
| 20261214153645 | 0103_guarded_location_merges | 0103_guarded_location_merges.sql | name-only |
| 20261214153646 | 0104_configure_location_capacity | 0104_configure_location_capacity.sql | name-only |
| 20261214153647 | 0105_dynamic_location_zone_contract | 0105_dynamic_location_zone_contract.sql | name-only |
| 20261214153648 | 0106_pallet_storage_type_guard | 0106_pallet_storage_type_guard.sql | name-only |
| 20261214153649 | 0107_receiving_storage_type_guard | 0107_receiving_storage_type_guard.sql | name-only |
| 20261214153650 | 0108_unassigned_layout_cells | 0108_unassigned_layout_cells.sql | name-only |
| 20261214153651 | 0109_create_rack_location | 0109_create_rack_location.sql | name-only |
| 20261214153652 | 0110_move_existing_map_location | 0110_move_existing_map_location.sql | name-only |
| 20261214153653 | 0111_configure_rack_defaults | 0111_configure_rack_defaults.sql | name-only |
| 20261214153654 | 0112_resize_warehouse_rack_grid | 0112_resize_warehouse_rack_grid.sql | name-only |
| 20261214153655 | 0113_rack_level_defaults_and_cell_overrides | 0113_rack_level_defaults_and_cell_overrides.sql | name-only |
| 20261214153656 | 0114_warehouse_areas | 0114_warehouse_areas.sql | name-only |
| 20261214153657 | 0115_restore_location_layout_defaults | 0115_restore_location_layout_defaults.sql | name-only |
| 20261214153658 | 0116_transfer_storage_eligibility | 0116_transfer_storage_eligibility.sql | name-only |
| 20261214161537 | 0118_save_reflowed_warehouse_racks | 0118_save_reflowed_warehouse_racks.sql | high-confidence candidate; ledger SQL NULL |
| 20261214163820 | 0119_save_rack_configuration | 0119_save_rack_configuration.sql | high-confidence candidate; ledger SQL NULL |
| 20261215082526 | 0120_user_preferences | 20261215082526_0120_user_preferences.sql | version+name |
| 20261215082557 | 0121_daily_inventory_report_schedule | 20261215082557_0121_daily_inventory_report_schedule.sql | version+name |
| 20261215082609 | 0122_personal_notification_email | 20261215082609_0122_personal_notification_email.sql | version+name |
| 20261215085210 | 0084_dashboard_configurations | 0084_dashboard_configurations.sql | name-only |
| 20261215085237 | 0096_audit_log_classification | 0096_audit_log_classification.sql | name-only |
| 20261215085454 | 0123_password_expiry_enforcement | 20261215085454_0123_password_expiry_enforcement.sql | version+name |
| 20261215085502 | 0124_harden_scheduled_relay_auth | 20261215085502_0124_harden_scheduled_relay_auth.sql | version+name |
| 20261215085932 | 0125_password_expiry_status | 20261215085932_0125_password_expiry_status.sql | version+name |
| 20261215100732 | 0126_dashboard_workspace | 0126_dashboard_workspace.sql | name-only |
| 20261215140611 | 0127_repair_rbac_identity_helpers | 0127_repair_rbac_identity_helpers.sql | name-only |
| 20261216115135 | policy_documents_and_acceptances | 0141_policy_documents_and_acceptances.sql | name-only |
| 20261216133941 | 0130_personal_reminders | 0130_personal_reminders.sql | name-only |
| 20261218092603 | 0133_sanitized_system_health_snapshots | 20261218092603_0133_sanitized_system_health_snapshots.sql | version+name |
| 20261218092732 | 0134_assistant_knowledge_vectors | 20261218092732_0134_assistant_knowledge_vectors.sql | version+name |
| 20261218092946 | 0135_harden_assistant_vector_rpc_acl | 20261218092946_0135_harden_assistant_vector_rpc_acl.sql | version+name |
| 20261218093047 | 0136_harden_internal_rpc_acls | 20261218093047_0136_harden_internal_rpc_acls.sql | version+name |
| 20261218101921 | 0146_email_delivery_lifecycle | 20261218101921_0146_email_delivery_lifecycle.sql | version+name |
| 20261218101935 | 0147_email_job_lifecycle | 20261218101935_0147_email_job_lifecycle.sql | version+name |
| 20261218101949 | 0148_notification_workflow_dedupe | 20261218101949_0148_notification_workflow_dedupe.sql | version+name |
| 20261218101957 | 0149_notification_outbox_jobs | 20261218101957_0149_notification_outbox_jobs.sql | version+name |
| 20261218102143 | 0150_notification_outbox_pending_backfill | 20261218102143_0150_notification_outbox_pending_backfill.sql | version+name |
| 20261220063720 | fix_notification_route_claim_ambiguous_columns | 20261220063720_fix_notification_route_claim_ambiguous_columns.sql | version+name |
| 20261220100821 | offline_scan_replay_receipts_baseline | 20261220100821_offline_scan_replay_receipts_baseline.sql | version+name |
| 20261220100841 | pick_list_dra_source_archive | 20261220100841_pick_list_dra_source_archive.sql | version+name |
| 20261220100847 | pick_short_recovery | 20261220100847_pick_short_recovery.sql | version+name |
| 20261220100858 | inspection_evidence_offline_replay | 20261220100858_inspection_evidence_offline_replay.sql | version+name |
| 20261220101006 | inspection_cases_per_lot_group_reconciled | 20261220101006_inspection_cases_per_lot_group_reconciled.sql | version+name |
| 20261220101012 | inspection_case_held_quantity_reconciled | 20261220101012_inspection_case_held_quantity_reconciled.sql | version+name |
| 20261220101019 | pick_damage_inspection_isolation | 20261220101019_pick_damage_inspection_isolation.sql | version+name |
| 20261220101025 | inspection_outbound_disposition | 20261220101025_inspection_outbound_disposition.sql | version+name |
| 20261220101032 | pick_list_cancellation_reconciliation | 20261220101032_pick_list_cancellation_reconciliation.sql | version+name |
| 20261220101539 | capacity_only_updates_preserve_committed_stock | 20261220101539_capacity_only_updates_preserve_committed_stock.sql | version+name |
| 20261220101546 | bulk_storage_position_capacity | 20261220101546_bulk_storage_position_capacity.sql | version+name |
| 20261220101552 | version_storage_position_limits | 20261220101552_version_storage_position_limits.sql | version+name |
| 20261220101559 | receiving_fit_snapshot_contents | 20261220101559_receiving_fit_snapshot_contents.sql | version+name |
| 20261220101605 | close_fully_received_pallet_wrrs | 20261220101605_close_fully_received_pallet_wrrs.sql | version+name |
| 20261220102009 | warehouse_layout_capacity_identity_fix | 20261220102009_warehouse_layout_capacity_identity_fix.sql | version+name |
| 20261220103353 | restrict_storage_capacity_internal_rpc_acl | 20261220103353_restrict_storage_capacity_internal_rpc_acl.sql | version+name |
| 20261220182258 | receiving_inbound_inspection_rls | 20261220182258_receiving_inbound_inspection_rls.sql | version+name |
| 20261220182317 | wrr_creation_drafts | 20261220182317_wrr_creation_drafts.sql | version+name |

## Interpretation

- Exact version/name matches include the restored timestamped sources and the
  production numeric sources.
- Name-only matches are unique local SQL candidates with a different local
  version prefix. They need source-commit provenance before being treated as
  checksum-equivalent.
- Any `AMBIGUOUS` or `MISSING` row is unresolved.
- Production has applied migration versions through `20261220182317`.
  The local-only `20261220182338_pallet_aware_transfer_movements.sql` is not
  applied to production. Current transfer actions and tests depend on its
  pallet-aware movement contract, so it is required by this local worktree.
- Current local migration filenames include versions that differ from
  production's timestamped ledger. Normal `db push` remains unsafe until
  those version/name mappings are repaired or documented in the migration
  workflow.

No production migration was applied during this reconciliation.

## Read-only refresh and local PostgreSQL replay — 2026-12-21

The Supabase `list_migrations` API was queried again read-only on 2026-12-21.
The live ledger is unchanged from the table above and ends at
`20261220182317 / wrr_creation_drafts`. In particular, the local
`20261220182318_receiving_unexpected_exceptions.sql`,
`20261220182338_pallet_aware_transfer_movements.sql`, and
`20261220200522_pallet_aware_stock_count.sql` are not applied to production.

A disposable PostgreSQL 16.15 container was used for local verification. The
fixture now includes `auth.users.encrypted_password`; the application-owned
`wims_security.password_allowed()` helper is no longer pre-created by the
fixture. The integration replay helper now maps timestamped 0120–0125 sources
to their embedded legacy migration numbers, maps 0126/0127 to their production
sequence, and provides semantic `migrationsBefore` / `migrationsThrough`
helpers. Unit coverage for these order boundaries passes. The focused
dashboard-workspace replay through 0126 also passes (4 tests).

The full integration suite, run before the latest ordering-helper edits,
reported 23 files failed, 6 passed, 2 skipped; 4 tests failed, 88 passed, and
691 were skipped. A focused receiving-loop replay after the ordering edit
stopped at `20261218092603_0133_sanitized_system_health_snapshots.sql` because
the earlier numbered `0142_sanitized_system_health_snapshots.sql` had already
created the same relation. This confirms that overlapping numbered and
timestamped sources need explicit source selection before a full replay can
pass. Historical import, opening-stock, and bulk-capacity integration tests
were updated to reference the restored production source filenames; they have
not yet passed as a complete suite. These results are local validation
evidence only and do not authorize or represent a production migration.

The local-only sources
`20261220182338_pallet_aware_transfer_movements.sql`,
`20261220200522_pallet_aware_stock_count.sql`, and
`20261221034654_inbound_pallet_inspection_disposition_ledger_and_idempotency.sql`
are not present in the production migration ledger. The disposition source is
reserved by the approved 01/07/11 amendment and was created directly in the
worktree (not by `supabase migration new`). A disposable PostgreSQL replay
through the disposition migration passes all 8 focused semantic tests. The
coverage includes split/store quantity conservation and idempotency, return,
Administrator write-off, stale/capacity rollback, disposition RLS, the
movement-adjusted post-disposition cycle-count snapshot, and the real
`createCycleCount` action persisting the source pallet content/allocation IDs.
The action now reads locations with `locations.read` and serializes session
creation per location with an advisory transaction lock; the local stock-count
candidate adds the matching partial unique active-session index. This is
local-only validation evidence. It does not authorize a production migration,
and migration-history reconciliation remains incomplete.

## Local-only forward repair reservation

The independent outbound manifest child-guard repair was submitted from
`20261221060000_fix_outbound_manifest_child_sources.sql` and registered in
production as `20261221231457_fix_outbound_manifest_child_sources.sql`.
The live function now resolves source rows via `manifest_line_id`, both
triggers remain installed, and the ledger contains 90 rows. The active
migration uses the actual registered version. Other source and replay issues
remain open.

The approved outbound discrepancy case/event work is reserved locally as
`20261221060001_outbound_discrepancy_resolution.sql`, after the manifest guard
repair. It is not present in the production ledger and remains a local
candidate pending disposable PostgreSQL validation.

Pick-list revision history is reserved as
`20261221060002_pick_list_revision_snapshots.sql`. It follows the outbound
discrepancy candidate, is not present in the production ledger, and requires
disposable PostgreSQL validation before production review.


## Local-only reservation after current production ledger

`20261221060003_pick_list_allocation_generations.sql` is reserved after
`20261221060002_pick_list_revision_snapshots.sql`. It is a local candidate only;
the production migration ledger still ends at `20261220182317 / wrr_creation_drafts`.
This reservation does not reconcile missing or renamed migrations and is not
permission to apply production changes.

`20261221060004_outbound_discrepancy_physical_disposition.sql` is reserved
after allocation generations for the post-manifest physical movement and
replacement-manifest reconciliation path. It is a candidate only. A prior
note claiming a focused replay for damaged-to-Inspection was too broad: no
canonical resolver/action/UI path is wired, and the candidate DDL uses a
parallel legacy table family rather than the canonical `outbound_pallet_*`,
`pallet_pick_allocations`, and `pallet_contents` records. No replay of this
candidate validates the approved end-to-end workflow. Missing-source recount,
damage disposition, atomic alternate recovery, and unidentified-extra
resolution remain blocked. The production ledger remains at
`20261220182317 / wrr_creation_drafts`; production application is not
authorized and source-map reconciliation is still open.

## NULL-statement source dispositions

For `20261214161537` and `20261214163820`, repository history plus
contemporaneous revision/spec-task records and the live RPC names/ownership
support the current 0118/0119 files as high-confidence source candidates. The
files match the archived local copies and their Git blobs. Production's
`statements`, `rollback`, `created_by`, and `idempotency_key` are all NULL,
however, and the live RPC bodies differ in length from the local SQL bodies.
Therefore exact production-applied SQL identity is historically unverifiable.
Retain the candidates as evidence, do not renumber or replay the applied
versions, and do not claim byte-equivalence. No trusted baseline artifact was
found; this disposition does not make full canonical replay possible.

## Live ledger pair reconciliation refresh (2026-12-21)

A direct read-only join of this CSV's 89 `(version, name)` pairs against
`supabase_migrations.schema_migrations` returned 89 exact pairs, zero missing
local pairs, zero unmapped production rows, and zero duplicate local versions.
The active migration directory has exactly 89 SQL files and every mapped
target exists. Normalized SQL comparison is recorded as matching for 87 rows;
the remaining two are the high-confidence, exact-source-unverifiable 0118/0119
rows above. This resolves the full ledger version/name inventory, not the
trusted-baseline/full-replay gate. Four normalized SQL hashes recur as local
duplicate sources; their distinct production versions remain separately
mapped and must not be collapsed or replayed twice into one schema.

The scoped PostgreSQL fixture currently excludes timestamped
`20261218092603_0133_sanitized_system_health_snapshots.sql` and
`20261218092732_0134_assistant_knowledge_vectors.sql` because running both
similarly named numbered sources encounters already-created objects. These
are not exact duplicates: their normalized hashes differ from `0142`/`0143`
(`f1ccf5d5062fca721801678640b479a1` vs
`7f8d86537db4c904526f2cf377da1a05`, and
`ac39dc32855a946c90e09ee534222942` vs
`f9b55e96e9826cdf2276386a2b0a77c1`). Their grants, policies, and DDL also
differ. Their effects need explicit reconciliation before a full replay. The
fixture also excludes `20261220100821_offline_scan_replay_receipts_baseline.sql`
even though its exact source lives at archived `0072` outside the active scan;
the replay baseline must supply that archived source or the effect is omitted.

## Forward candidate rehearsal against live production schema (2026-12-21)

A schema-only `pg_dump` of the connected production database was restored into
disposable PostgreSQL 17.6. The export contains no warehouse rows. For the
local restore only, unavailable managed extensions `pg_cron`, `pg_net`,
`pg_stat_statements`, and `supabase_vault` were omitted; the remaining public
catalog counts matched the read-only live database exactly (114 tables, 7
views, 1477 columns, 783 constraints, 356 policies, 91 triggers, and 132
functions).

The following forward candidate sequence then replayed successfully, each file
in its own transaction: `20261220182318`, `20261220182338`, `20261220200522`,
`20261221034654`, `20261221060000`, `20261221060002`, `20261221060003`,
`20261221163000`, and `20261221170000`. The parallel legacy candidates
`20261221060001` and `20261221060004` were deliberately excluded. This is a
forward DDL compatibility rehearsal against a current-production schema
snapshot, not a historical migration-chain replay and not runtime/RLS,
concurrency, rollback, or workflow verification. No production migration was
applied.
