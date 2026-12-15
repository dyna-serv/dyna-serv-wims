# Warehouse dashboard widget catalog

This catalog separates widgets in the office dashboard picker from ideas that
could reuse reporting data. The picker is defined by
[`WIDGET_REGISTRY`](../../lib/dashboard/config.ts). The authoritative access
decision remains on the server. This catalog does not grant access or add widgets.

## Available in the dashboard picker

The format column lists registered choices. Some widgets currently render a
summary rather than a historical trend. The displayed title can be changed.

| Widget | Display and meaning | Required capability |
| --- | --- | --- |
| Stock Health Summary | KPI or table for low stock, held lots and inspection pass rate, with floor queues and current stock where available | `reporting.read`; receiving and pick queues also require their respective access |
| Receiving Volume | KPI for receiving documents in progress | `receiving.view` |
| Outgoing Volume | KPI for outgoing quantity in the selected period | `pick_list.read` |
| Weekly Outgoing Trend | Line or bar for outgoing quantity and CBM | `pick_list.read` |
| Low Stock Items | KPI or table for the low stock count | `reporting.read` |
| Recent Receiving | Activity list or table of receiving documents | `receiving.view` |
| Recent Outgoing | Activity list or table of pick lists | `pick_list.read` |
| Location Occupancy | Donut or bar showing storage allocation by zone | `reporting.read` |
| Inventory Model Summary | KPI for inbound quantity under the selected Inventory Model filter | `reporting.read` |
| Stock Movement Trend | Line, bar or area for inbound and outbound movement | `reporting.read` |
| Delivery Performance | Line for delivery receipt conformance when available | `reporting.read` |
| Pick List Summary | KPI or table format for active pick lists | `pick_list.read` |
| Recent Activity | Merged activity list using only the receiving and outgoing sources the user can access | Access to each underlying source |
| Quick Access | Links to permitted warehouse and reporting pages | Access to each linked page |
| Announcement / Notes | Plain text note | `dashboard.customize` to edit |
| My Work Queue | Bounded links and totals for pending approvals, inspections, receiving discrepancies and pick lists | Each workflow's own permission |
| Shift Summary | Confirmed receiving documents, dispatched commitments and current unresolved work for the selected period | Receiving and outgoing permissions apply independently |
| Actionable Alerts | Low-stock items, open receiving discrepancies and expired pending approvals | Each source's inventory, receiving or approval permissions |
| Period Comparison | Bar chart of receiving and outgoing counts for equal elapsed periods | Receiving and outgoing permissions apply independently |
| Inventory Aging | Lot counts by age since first receipt, including unknown ages | `reporting.read`, `inventory.read`, `items.read` |
| Inspection Queue | Open inspections with workflow links | `inspection.perform` |
| Stock Count Progress | Counted versus total lines for active count sessions | `cycle_count.view` |

The `delivery-performance` key may retain an older saved title mentioning OTIF.
Receipt conformance measures recorded delivery receipts and does not establish
on-time or in-full delivery. Verify the saved title when reviewing older layouts.
See [`CustomizableDashboard`](../../components/dashboard/CustomizableDashboard.tsx)
and the [dashboard query layer](../../lib/db/queries/dashboard.ts) for rendering
and source details.

## Further operational widgets

These are candidates for the picker or report workspace. The source helpers exist
under the approved reporting feature, but a new picker entry still needs its
own registry entry, bounded loader, permission checks and verification. Use
`reporting.read` for reporting views and the indicated source permission when
exposing a module-specific widget. Scope queries before returning data.

| Widget idea | Suggested display | Source and checks |
| --- | --- | --- |
| Lots in stock | KPI and comparison by Inventory Model | `getInventoryKpis`, `getFlowPartitionSummary` in [inventory](../../lib/analytics/queries/inventory.ts) |
| Committed and available stock | KPI, stacked bar or lot table | `getInventoryKpis`, `getStockLevelSummary`; use `lot_inventory_totals` for aggregate quantities |
| Lot status distribution | Donut or bar by lot status | `getLotStatusDistribution`; filter to authorized scope |
| Low stock by item | Ranked table with reorder level and available quantity | `getLowStockItems`; `reporting.read` |
| FIFO / FEFO queue health | Table of next eligible lots, age and expiry | `getFifoFefoQueueHealth`; show actual allocation rules and blocked states accurately |
| Inventory Model mix | Bar for lots, items, available quantity or occupied CBM | `getFlowPartitionSummary`; avoid combining quantities and CBM on one scale |
| Stock level detail | Searchable lot and item table | `getStockLevelSummary`; use per-location balances only for authorized detail |
| Receiving volume | Line or bar of WRR counts by day, week or month | `getWrrVolumeTrend` in [receiving](../../lib/analytics/queries/receiving.ts); `receiving.view` for receiving-only access |
| Receiving quality | KPI for discrepancy rate and average confirmation time | `getReceivingQuality`; report missing measurements as unavailable |
| Inspection outcomes | Stacked bar of conformance and recorded reasons | `getInspectionOutcomes`; `reporting.read` |
| Top received items | Ranked bar with receipt frequency | `getTopReceivedItems`; confirmed WRRs in the selected period |
| Pick list volume | Line or bar of created and dispatched pick list counts | `getPickListVolumeTrend` in [outbound](../../lib/analytics/queries/outbound.ts); `pick_list.read` for pick-list-only access |
| Outgoing quantity and CBM | Two series with separate units | `getPickListQtyAndCbmTrend`; verify whether the requested view means requested or dispatched quantities |
| Dispatch outcomes | KPI or bar of dispatched and cancelled/expired commitments | `getDispatchRate`; verify denominator and count grain before presenting a percentage |
| Top dispatched items | Ranked bar of quantities and dispatch frequency | `getTopDispatchedItems`; dispatched pick lists only |
| Activity by Inventory Model | Bar of pick list counts by VMI, Trading and Supplies | `getPickListCountByFlow`; `reporting.read` |
| Commitment duration | Median and quartiles in hours | `getCommitmentDuration`; label the timestamp basis used by the query |
| Receipt conformance | Line and KPI for dispatched pick lists with a recorded receipt | `getDeliveryConformanceTrend`, `getDeliveryConformanceKpi` in [conformance](../../lib/analytics/queries/conformance.ts); target 98% per spec 16 |
| Movement throughput | Line or bar for receiving, putaway and pick quantities | `getThroughputReport` in [reports](../../lib/db/queries/reports.ts); check whether putaway duplicates receipt quantities before combining |
| Activity calendar | Heatmap of transaction counts by date and Inventory Model | `getActivityHeatmap` in [heatmap](../../lib/analytics/queries/heatmap.ts); trailing 52 weeks |
| Current capacity | Utilized versus available CBM by zone or location | `getDashboardLocationOccupancy` in [dashboard queries](../../lib/db/queries/dashboard.ts); confirm capacity and volume units |
| Recent work and exceptions | Activity feed of permitted receiving and picking records | Existing dashboard page loaders and inspection outcomes; do not expose records from inaccessible modules |

## Financial reporting only

These are candidates for `/reports`. The root office dashboard excludes financial
data. Require `reporting.financial_read` for the financial values in addition to
the applicable reporting access. Export actions also require `reporting.export`.
Check the source contract before presenting estimated values as actual charges.

| Widget idea | Suggested display | Source and checks |
| --- | --- | --- |
| Trading revenue, cost and margin | KPI and period trend | `getTradingMarginReport` in [reports](../../lib/db/queries/reports.ts); use finalized pricing and label the period |
| Trading margin by category | Bar or table | `getTradingMarginReport` category breakdown; validate sale and cost treatment |
| VMI storage accrual and billing | KPI, organization table and daily detail | `getVmiBillingReconciliationReport` in [reports](../../lib/db/queries/reports.ts); use the billing ledger and period status |
| Inventory valuation | KPI with a clear valuation basis | `getReportsExecutiveKpis` with financial access; reconcile valuation basis to the pricing contract |
| GMROI and turnover | KPI and trend if a historical basis is available | `getGmroiAndTurnover` in [trading](../../lib/analytics/queries/trading.ts); current helper uses a snapshot as average inventory, so verify before calling it an average |
| Aging and slow stock | Age buckets and value by item | `getDeadStockAndAgingReport`; current bucket named 90+ includes ages above 60 days, so correct labels and validate thresholds first |
| Margin and turnover matrix | Scatter plot by item | `getStarsAndDogsMatrix`; validate joins and aggregation before use |
| Distribution cost | Monthly cost, cost per unit and cost per CBM | `getTotalDistributionCost` in [spatial](../../lib/analytics/queries/spatial.ts); verify cost ownership and CBM conversion |
| VMI liability aging | Age buckets by organization | `getConsignmentLiabilityAging` in [VMI](../../lib/analytics/queries/vmi.ts); current helper estimates from item cost and can return sample rows. Use billing ledger data before publishing |
| VMI organization performance | Receiving volume and discrepancies by organization | `getVendorScorecards`; remove sample fallback and fixed on-time rate before enabling |
| VMI stockout risk | Item table with available quantity and reorder deficit | `getVmiStockoutRisk`; validate threshold and organization scope; no future demand forecast implied |

## Data gaps to resolve first

| Requested view | Current limitation |
| --- | --- |
| Actual OTIF, on-time delivery, first-attempt delivery, damage rate | Receipt presence alone cannot establish these metrics. Dispatch scheduling and delivery tracking remains deferred under spec 19. |
| Sell-through comparison | `getSellThroughComparison` in [VMI](../../lib/analytics/queries/vmi.ts) returns fixed sample values. Replace with a verified live calculation. |
| Storage profitability by location | `getStorageProfitabilityHeatmap` in [spatial](../../lib/analytics/queries/spatial.ts) is a stub. A location-level cost allocation contract is needed. |
| Days until storage is full | `getSpaceUtilizationForecast` returns current capacity only. Growth rate and days to full are null. |
| Picking density by aisle and bay | `getWarehousePickingDensity` references `source_location_id`; canonical transactions use `from_location_id`. Validate the location mapping and spatial model first. |
| Forecast demand, labor productivity and predicted delays | No verified demand, labor time or delivery schedule source is established here. Define and approve the source and calculation before adding these views. |

## Permission and display rules

- The office dashboard editor requires `dashboard.customize`. The server checks
  the capabilities for each selected widget and its filters on every read and save.
- Users may choose a location, Organization or Inventory Model only where the
  widget supports it and the current account has access. A saved choice never
  grants access after a permission changes.
- Warehouse staff retain the floor workflow. Organization users use the scoped
  Organization Portal and never receive financial values through the root dashboard.
- Date ranges, grouping, formats and filters depend on each widget's schema.
  Use actual units, label the time period and distinguish unavailable data from
  a successful query with no matching records.
