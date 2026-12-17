import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";

/** Staged pallets whose saved Step 2 carton totals do not yet match their contents. */
export async function getPalletDraftsNeedingLocations(wrrId: string): Promise<string[]> {
  const rows = await db.execute(sql`
    SELECT d.id
    FROM public.receiving_pallet_drafts d
    WHERE d.wrr_id = ${wrrId}
      AND d.status = 'staged'
      AND EXISTS (
        SELECT 1
        FROM public.receiving_pallet_draft_contents dc
        WHERE dc.draft_id = d.id
          AND dc.carton_count <> COALESCE((
            SELECT SUM(a.carton_count)::integer
            FROM public.receiving_pallet_draft_allocations a
            WHERE a.draft_content_id = dc.id
          ), 0)
      )
    ORDER BY d.created_at, d.id
  `) as Array<{ id: string }>;
  return rows.map((row) => row.id);
}
