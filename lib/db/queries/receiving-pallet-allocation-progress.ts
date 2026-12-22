import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";

/** Staged pallets with incomplete or invalid saved allocations. */
export async function getPalletDraftsNeedingLocations(wrrId: string): Promise<string[]> {
  const rows = await db.execute(sql`
    SELECT d.id
    FROM public.receiving_pallet_drafts d
    WHERE d.wrr_id = ${wrrId}
      AND d.status = 'staged'
      AND (
        EXISTS (
          SELECT 1
          FROM public.receiving_pallet_draft_contents dc
          WHERE dc.draft_id = d.id
            AND dc.carton_count <> COALESCE((
              SELECT SUM(a.carton_count)::integer
              FROM public.receiving_pallet_draft_allocations a
              WHERE a.draft_content_id = dc.id
            ), 0)
        )
        OR EXISTS (
          SELECT 1
          FROM public.receiving_pallet_draft_allocations a
          LEFT JOIN public.locations l ON l.id = a.location_id
          WHERE a.draft_id = d.id
            AND (
              l.id IS NULL
              OR l.is_active IS DISTINCT FROM true
              OR l.location_type IS DISTINCT FROM 'storage'
              OR EXISTS (
                SELECT 1
                FROM public.pallets p
                WHERE p.location_id = a.location_id AND p.status = 'active'
              )
              OR EXISTS (
                SELECT 1
                FROM public.receiving_pallet_draft_allocations other_allocation
                INNER JOIN public.receiving_pallet_drafts other_draft ON other_draft.id = other_allocation.draft_id
                WHERE other_allocation.location_id = a.location_id
                  AND other_draft.status = 'staged'
                  AND other_draft.id <> d.id
                  AND (SELECT COUNT(DISTINCT other_location.location_id)
                    FROM public.receiving_pallet_draft_allocations other_location
                    WHERE other_location.draft_id = other_draft.id) = 1
              )
            )
        )
      )
    ORDER BY d.created_at, d.id
  `) as Array<{ id: string }>;
  return rows.map((row) => row.id);
}
