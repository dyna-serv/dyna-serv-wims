import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { reportRangeInstants, type ReportRange } from "@/lib/reports/filters";

export type ModelMonetizationReport = {
  vmi: { currency: string; billedCbmDays: number; storageCharges: number; daily: { date: string; cbmDays: number; charges: number }[] };
  trading: { currency: string; salesRevenue: number; cogs: number; grossMargin: number; ownedStockCost: number; agedStockCost: number; noSalesInPeriodCost: number; daily: { date: string; revenue: number; cogs: number; margin: number }[] };
};

const n = (value: unknown) => Number(value ?? 0);

/** Capability-gated caller only. Uses the same canonical source ledgers as Billing & Pricing. */
export async function getModelMonetizationReport(range: ReportRange): Promise<ModelMonetizationReport> {
  const { startDate, endDate } = reportRangeInstants(range);
  const [vmiRows, tradingRows, stockRows] = await Promise.all([
    db.execute<{ date: string; cbm_days: string; charges: string }>(sql`
      SELECT ledger_date::text AS date,
        COALESCE(SUM(billed_balance_cbm), 0)::text AS cbm_days,
        COALESCE(SUM(storage_amount_usd), 0)::text AS charges
      FROM vmi_daily_balance_ledger
      WHERE ledger_date >= ${range.from}::date
        AND ledger_date <= ${range.to}::date
      GROUP BY ledger_date ORDER BY ledger_date`),
    db.execute<{ date: string; revenue: string; cogs: string; currency: string }>(sql`
      SELECT date_trunc('day', til.locked_at)::date::text AS date,
        COALESCE(SUM(til.qty * COALESCE(til.sell_price, 0)), 0)::text AS revenue,
        COALESCE(SUM(til.qty * til.buy_cost), 0)::text AS cogs, til.currency
      FROM trading_invoice_lines til
      JOIN pick_list_items pli ON pli.id = til.pick_list_item_id
      JOIN pick_lists pl ON pl.id = pli.pick_list_id
      WHERE til.direction = 'sale' AND pl.flow_type = 'trading'::flow_type
        AND pl.status = 'dispatched'::pick_list_status
        AND til.locked_at >= ${startDate.toISOString()}::timestamptz
        AND til.locked_at <= ${endDate.toISOString()}::timestamptz
      GROUP BY 1, til.currency ORDER BY 1`),
    db.execute<{ owned_cost: string; aged_cost: string; no_sales_cost: string; currencies: string | null }>(sql`
      WITH lot_cost AS (
        SELECT l.id, l.lot_number,
          GREATEST(COALESCE(lit.qty_remaining, 0), 0) * COALESCE(l.unit_cost, i.buying_price, 0) AS cost,
          i.currency,
          (SELECT MIN(it.created_at) FROM inventory_transactions it
            WHERE it.lot_id = l.id AND it.movement_type = 'receiving'::movement_type) AS received_at
        FROM lots l JOIN items i ON i.id = l.item_id
        JOIN lot_inventory_totals lit ON lit.lot_id = l.id
        WHERE l.flow_type = 'trading'::flow_type AND l.status = 'available'::lot_status
          AND lit.qty_remaining > 0
      )
      SELECT COALESCE(SUM(cost), 0)::text AS owned_cost,
        COALESCE(SUM(cost) FILTER (WHERE received_at < ${endDate.toISOString()}::timestamptz - INTERVAL '90 days'), 0)::text AS aged_cost,
        COALESCE(SUM(cost) FILTER (WHERE NOT EXISTS (
          SELECT 1 FROM pick_list_items pli JOIN pick_lists pl ON pl.id = pli.pick_list_id
          JOIN trading_invoice_lines til ON til.pick_list_item_id = pli.id
          WHERE pli.lot_number = lot_cost.lot_number AND pl.flow_type = 'trading'::flow_type
            AND pl.status = 'dispatched'::pick_list_status AND til.direction = 'sale'
            AND til.locked_at >= ${startDate.toISOString()}::timestamptz
            AND til.locked_at <= ${endDate.toISOString()}::timestamptz
        )), 0)::text AS no_sales_cost,
        string_agg(DISTINCT currency, ',') AS currencies
      FROM lot_cost`),
  ]);
  const tradingCurrencies = new Set(tradingRows.rows.map((r) => r.currency));
  const stockCurrencies = new Set((stockRows.rows[0]?.currencies ?? "").split(",").filter(Boolean));
  if (tradingCurrencies.size > 1 || stockCurrencies.size > 1 || (tradingCurrencies.size && stockCurrencies.size && [...tradingCurrencies][0] !== [...stockCurrencies][0])) {
    throw new Error("Trading report contains multiple currencies and no approved conversion source.");
  }
  const vmiDaily = vmiRows.rows.map((r) => ({ date: r.date, cbmDays: n(r.cbm_days), charges: n(r.charges) }));
  const tradingDaily = tradingRows.rows.map((r) => ({ date: r.date, revenue: n(r.revenue), cogs: n(r.cogs), margin: n(r.revenue) - n(r.cogs) }));
  return {
    vmi: { currency: "USD", billedCbmDays: vmiDaily.reduce((s, r) => s + r.cbmDays, 0), storageCharges: vmiDaily.reduce((s, r) => s + r.charges, 0), daily: vmiDaily },
    trading: { currency: [...tradingCurrencies][0] ?? [...stockCurrencies][0] ?? "USD", salesRevenue: tradingDaily.reduce((s, r) => s + r.revenue, 0), cogs: tradingDaily.reduce((s, r) => s + r.cogs, 0), grossMargin: tradingDaily.reduce((s, r) => s + r.margin, 0), ownedStockCost: n(stockRows.rows[0]?.owned_cost), agedStockCost: n(stockRows.rows[0]?.aged_cost), noSalesInPeriodCost: n(stockRows.rows[0]?.no_sales_cost), daily: tradingDaily },
  };
}
