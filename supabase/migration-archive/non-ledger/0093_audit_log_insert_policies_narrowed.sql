-- audit_log INSERT policies for authenticated callers, each narrowed to the
-- one writer action it exists for.
--
-- Requirements:
--   specs/13-trading-orders-and-pricing/requirements.md R2.3 ("Price overrides
--     ... require trading.price_override and a mandatory written reason,
--     appended to an immutable audit log").
--   specs/08-outgoing-withdrawal-and-two-stage-commitment shortage reporting:
--     tasks.md "Shortage (v1)" (resolved 2026-08-08) and requirements.md D-PK2
--     ("When a stop is short, the stop is marked short and the system shows
--     the quantity still missing"). 08 has no numbered requirement for the
--     shortage audit row itself; D-PK2's second sign-off is not separately
--     recorded (revision-log.md 2026-12-10).
--
-- Finding (0086 verification, 2026-12-11): 0039's
-- audit_log_insert_trading_price_override only tested trading_prices.override,
-- so an administrator or supervisor could insert ANY audit_log row through the
-- API - any action, entity and actor - for example a forged scan_mode_changed
-- row (verifier: ok, rows=1).
--
-- Only two app writes reach audit_log under the caller's RLS session
-- (withRlsTransaction); every other app write uses the owner db client and
-- definer functions run as BYPASSRLS roles, so neither is affected here:
--   1. lib/actions/trading-pricing.ts freezeTradingPrice Step 8:
--      action 'trading_price_override', entity 'trading_invoice_lines'.
--   2. lib/actions/withdrawals.ts reportLocationShortage (after
--      requirePermission pick_list.execute): action
--      'pick_list_shortage_reported', entity 'pick_list_item'. Before this
--      file it passed only for callers who also held trading_prices.override
--      (supervisor, administrator) and was rejected for warehouse_staff.
--
-- Policies (permissive, so a row passes if either accepts it):
--   audit_log_insert_trading_price_override (replaces 0039's, same name):
--     trading_prices.override AND that action/entity AND actor = auth.uid()
--     AND entity_id is a trading_invoice_lines row the caller created (read
--     under the caller's RLS, which Step 7's INSERT ... RETURNING already needs).
--   audit_log_insert_pick_list_shortage (new):
--     pick_list.execute (global, as in 0029/0034) AND that action/entity AND
--     actor = auth.uid() AND entity_id is a pick_list_items row the caller can
--     read under their own RLS.
-- The INSERT grant to authenticated (0039) is unchanged.

BEGIN;

DROP POLICY IF EXISTS audit_log_insert_trading_price_override ON public.audit_log;
--> statement-breakpoint
CREATE POLICY audit_log_insert_trading_price_override ON public.audit_log
  FOR INSERT TO authenticated
  WITH CHECK (
    rbac_internal.has_permission('trading_prices', 'override', 'global')
    AND action = 'trading_price_override'
    AND entity_type = 'trading_invoice_lines'
    AND actor_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.trading_invoice_lines til
      WHERE til.id = audit_log.entity_id AND til.created_by_user_id = auth.uid()
    )
  );
--> statement-breakpoint

DROP POLICY IF EXISTS audit_log_insert_pick_list_shortage ON public.audit_log;
--> statement-breakpoint
CREATE POLICY audit_log_insert_pick_list_shortage ON public.audit_log
  FOR INSERT TO authenticated
  WITH CHECK (
    rbac_internal.has_permission('pick_list', 'execute', 'global')
    AND action = 'pick_list_shortage_reported'
    AND entity_type = 'pick_list_item'
    AND actor_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.pick_list_items pli
      WHERE pli.id = audit_log.entity_id
    )
  );

COMMIT;
