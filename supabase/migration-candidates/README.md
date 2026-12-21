# Migration candidates

`20261221163000_outbound_source_discrepancies.sql` is candidate DDL for the
approved exact source-pallet discrepancy workflow. It has no completed atomic
resolver/action/UI path and has not passed a canonical PostgreSQL replay with
realistic RLS/concurrency/rollback tests. It remains outside the active
migration directory and must not be applied to production yet.
