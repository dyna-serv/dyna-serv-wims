# Amendment — Operator-Selected Sheet Scope and Item Identifiers

Status: Approved — 2026-12-22.

This amendment makes operator choices the sole authority for organization,
inventory model, and import treatment. Workbook names, headers, and values may
inform source-column suggestions only. Existing staging, validation,
reconciliation, audit, approval, commit, and palletization safeguards remain
binding.

## Requirements

1. Before column mapping, require an explicit organization, inventory model,
   and import treatment for every sheet. Do not preselect these values from
   workbook content or detected sheet roles.
2. Require the relevant date boundary for opening snapshots and historical
   incoming/outgoing sheets. Evidence and master-data sheets do not require a
   movement date boundary.
3. Keep operator-selected scope authoritative through AI suggestions, staging,
   validation, and commit. Detection may order or explain suggestions but may
   not change a selected organization, model, or treatment.
4. Map item identifiers according to their source meaning:
   - `item_code` is the WIMS item code. For VMI, the customer's Item Code can
     be the WIMS item code.
   - `customer_item_code` is the end-customer's item identifier and remains
     separate from the importing customer and WIMS item code.
   - `supplier_item_code` is the supplier's identifier.
   - `dsgc_item_number` is the company's DSGC/internal identifier. Trading
     uses this as its WIMS item code. The company may map its own DSGC column,
     or explicitly adopt the supplier code by mapping that source column to
     both supplier and DSGC fields.
5. Generic headers such as `Item Code` must be surfaced for review when their
   meaning depends on the selected model. End-customer, supplier, and DSGC
   aliases must map to their distinct canonical fields.
6. Preserve multiple explicit targets from one source column where an
   operator deliberately maps a supplier identifier to both supplier and
   company DSGC fields. Never infer supplier-code adoption.
7. Keep the setup concise and per-sheet. Clearly label controls, show selected
   scope in a compact summary after setup, and explain model-specific code
   meaning beside item mapping. No modal is required for routine sheet setup.

## Design guidance reviewed

Reviewed current Apple HIG Layout, Accessibility, Entering Data, Labels,
Feedback, and Design Principles. Apply them as accessible web patterns:
explicit labels, clear grouping, progressive disclosure, touch-sized controls,
and inline validation that tells the operator what is missing. Do not claim
Apple-platform conformance. Local `/ui-ux-pro-max` and `unslop` guidance applies
to the same compact information hierarchy and restrained visual emphasis.

## Tasks

- [x] Require per-sheet organization, inventory model, import treatment, and
      required dates before mapping.
- [x] Keep selected scope authoritative in AI prompts and suggestions.
- [x] Separate customer, supplier, company DSGC, and WIMS item identifiers.
- [x] Support deliberate supplier-code adoption as the DSGC/WIMS code.
- [x] Add regression tests for scope-bound AI suggestions, identifier aliases,
      explicit fan-out mappings, and trading WIMS-code derivation.
- [x] Run focused migration tests and type checking.

## Sign-off

- Technical Lead: System — approved 2026-12-22.
- Product/Operations Lead: User — approved in the implementation request,
  2026-12-22.
