-- Preserve legacy item-to-organization assignments when adopting the canonical
-- item_organization_links relation. Explicit existing links always win.
INSERT INTO public.item_organization_links (item_id, party_id)
SELECT i.id, i.default_supplier_party_id
FROM public.items i
WHERE i.default_supplier_party_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.item_organization_links existing
    WHERE existing.item_id = i.id
  )
ON CONFLICT (item_id) DO NOTHING;
