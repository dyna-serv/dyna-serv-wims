# Office dashboard and reports visual refresh — Spec 16 tasks

Status: Approved

## Sign-off

- [x] Product Owner — User, 2026-12-21.
- [x] Technical Lead — System, standing second-approver convention, 2026-12-21.

## Implementation tasks

- [ ] Refine report title, KPI, panel spacing, and chart hierarchy to the
  approved compact 14px panel-heading treatment.
- [ ] Reuse or add typed React/Recharts components for supported throughput,
  conformance, activity, stock status/aging, and model-specific financial
  visualizations. Reconcile each candidate with existing query fields first.
- [ ] Preserve editable panel registry, saved preferences, configuration,
  filters, keyboard alternatives, and responsive single-column fallback.
- [ ] Preserve capability checks, RLS, financial gates, data-source semantics,
  exports, destination links, and empty/unavailable states.
- [ ] Verify reduced-motion and normal chart transitions, keyboard use, data
  summaries/tables, narrow and wide layouts, and accessibility on `/reports`
  and `/reports/inventory`.

No task is marked complete by this approval. Verification evidence must be
recorded before implementation completion.
