# Model-Specific Inventory Value and Monetization Amendment

Status: Approved
Updated: 2026-12-20

## Purpose

Add a financial reporting panel to `/reports` that distinguishes VMI warehousing
income from Trading owned-stock capital and sales. Users with
`reporting.financial_read` can filter by Inventory Model and reporting period.
The panel must not imply that VMI customer-owned stock is warehouse-owned
capital.

## VMI — customer warehousing

- Report occupied CBM and billable CBM-days for the selected period, using the
  canonical VMI daily balance ledger and the existing contract threshold/rate
  rules owned by Spec 12.
- Show storage charges accrued for the period as warehousing revenue, and
  separate billed, paid, and outstanding amounts only where canonical billing
  records support each status.
- Show customer stock value only as an explicitly labelled reference value
  when an authoritative valuation is available. Never add it to owned capital
  or describe it as Trading inventory value.
- Trend occupied/billable CBM-days and storage charges over time. Permit
  drill-down by Organization. Do not derive charges by multiplying a current
  CBM snapshot by days.

## Trading — bought and sold

- Report current owned stock at cost, stock associated with completed sales in
  the selected period, recognized sales revenue, cost of goods sold, and
  realized gross margin as separate measures.
- Report idle/aged owned stock value at cost using age since canonical
  confirmed receipt and movement/sales history. Provide age bands (0–30,
  31–60, 61–90, 90+ days) and identify unsold value without treating age alone
  as proof of unsold status.
- Trend sales revenue, COGS, realized margin, owned stock at cost, and aged
  stock value. Clearly distinguish current stock snapshots from period flows.
- Use canonical Trading invoice/dispatch and inventory sources; do not infer
  sales from all picks or use placeholder prices, seed data, or silently
  substituted values.

## Shared behavior and access

- Provide an Inventory Model selector (VMI, Trading; Supplies only when a
  financial valuation contract exists) and date interval controls. Changing
  the model updates the panel and URL state. VMI and Trading use their own
  meaningful units and measures rather than forced currency equivalence.
- Show source period, currency, valuation basis, and as-of date. Do not combine
  currencies without an approved conversion source.
- Gate the full financial panel and its data at the query/projection boundary
  with `reporting.financial_read`. Party users never see cost, margin, or
  warehouse-wide financial data.
- On absent or incomplete source data, show unavailable/partial states and
  explain the missing source. Never display zero as a substitute for missing
  data.

## Billing page relationship

- `/billing` is a redirect to `/billing-pricing`; the latter is the source
  operational/financial workspace. The reporting panel is a read-only summary
  and trend view, not a second billing calculator or a path that changes rates,
  invoices, statements, or payments.
- VMI reporting reuses the established `vmi_daily_balance_ledger` results and
  existing VMI period/charge/payment records. The billing page's
  `getVmiCbmLedgerSummary` already sums ledger `storage_amount_usd` and derives
  displayed CBM from ledger billed balances; the reports panel should use the
  same canonical semantics and period boundaries. It must not calculate charges
  from current stock × current rate because threshold and contract rules are
  applied per day.
- Trading reporting reuses immutable `trading_invoice_lines` sale snapshots
  for sold quantity, revenue, and COGS/margin, with the existing internal-price
  visibility rules. Billing's `getTradingMarginLedger` is a line-level source;
  period aggregates must use those locked sale snapshots and canonical
  dispatch association, not current item prices or raw pick quantities.
- Inventory at cost and unsold/aged stock remain inventory analytics, not
  billing totals. They use current canonical stock balances and confirmed
  receiving/movement history. Keep these snapshot/aging measures visually
  separate from billed VMI charges and period Trading sales.
- Provide a clear link from the report's VMI billing summary to the matching
  VMI ledger/period in `/billing-pricing?section=ledger&subtab=vmi...`, and from
  Trading sales/margin to its Trading ledger view. Preserve selected month/year
  and Organization when supported by destination parameters. Do not claim the
  destination is filtered if the billing route cannot honor those parameters.
- The report must show the same source period and totals as the corresponding
  billing ledger for overlapping measures. Reconciliation differences must be
  explained (for example, accrual versus issued statement versus payment), not
  silently collapsed into a single "income" number.

## Acceptance criteria

- VMI view reports ledger-backed occupied/billable CBM-days and storage
  accruals, with billing status only from canonical records.
- Trading view reports owned stock cost, completed sales/revenue, COGS, margin,
  and aged/unsold stock cost as distinct measures.
- Inventory Model and period filters affect the displayed data and shareable
  URL state.
- Age classification uses confirmed receiving time and movement/sales evidence;
  no age-only claim of zero sales velocity is made.
- Financial values are capability-gated, and party users receive no protected
  columns or totals.
- No synthetic/fallback financial data is presented as live reporting.
- Report VMI charge totals reconcile to the billing VMI ledger for the same
  selected period; Trading sold revenue/COGS reconcile to immutable sale lines
  in the Trading ledger.
- Accessible chart summaries and tabular equivalents accompany visualizations.

## Sign-off

- [x] Product Owner approval — User, 2026-12-20.
- [x] Second specification approval — System standing auto-sign-off convention after design reconciliation, 2026-12-20.
