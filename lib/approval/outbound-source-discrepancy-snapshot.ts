import { z } from "zod";

export const OutboundSourceDiscrepancySnapshotSchema = z.object({
  discrepancy_id: z.string().uuid(),
  discrepancy_version: z.number().int().positive(),
  manifest_line_id: z.string().uuid(),
  manifest_source_id: z.string().uuid(),
  allocation_id: z.string().uuid(),
  source_pallet_id: z.string().uuid(),
  source_pallet_label: z.string().min(1).max(100),
  pallet_content_id: z.string().uuid(),
  source_location_id: z.string().uuid(),
  source_content_updated_at: z.string().datetime(),
  source_allocation_updated_at: z.string().datetime(),
  spq_snapshot: z.number().int().positive(),
  expected_cartons: z.number().int().nonnegative(),
  expected_quantity: z.number().int().nonnegative(),
  recounted_cartons: z.number().int().nonnegative(),
  recounted_quantity: z.number().int().nonnegative(),
  condition: z.enum(["missing", "damaged", "wrong_lot", "extra"]),
  opened_by_user_id: z.string().uuid(),
  recounted_by_user_id: z.string().uuid(),
}).refine((snapshot) => snapshot.expected_quantity === snapshot.expected_cartons * snapshot.spq_snapshot && snapshot.recounted_quantity === snapshot.recounted_cartons * snapshot.spq_snapshot, {
  message: "Carton and base quantities must reconcile to the frozen SPQ.",
});

export type OutboundSourceDiscrepancySnapshot = z.infer<typeof OutboundSourceDiscrepancySnapshotSchema>;
