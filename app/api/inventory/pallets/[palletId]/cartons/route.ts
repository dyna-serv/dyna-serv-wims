import { NextRequest, NextResponse } from "next/server";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { listPalletDigitalCartons } from "@/lib/db/queries/pallet-monitoring";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ palletId: string }> }) {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "inventory.read");
  if (permission.kind !== "authorized") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { palletId } = await params;
  const locationId = request.nextUrl.searchParams.get("locationId") ?? "";
  const parsedOffset = Number(request.nextUrl.searchParams.get("offset") ?? "0");
  if (!locationId || !/^[0-9a-f-]{36}$/i.test(locationId) || !Number.isInteger(parsedOffset) || parsedOffset < 0 || parsedOffset > 100000) {
    return NextResponse.json({ error: "Choose a valid pallet location and try again." }, { status: 400 });
  }
  const rows = await listPalletDigitalCartons(db, palletId, locationId, parsedOffset);
  return NextResponse.json({ rows, hasMore: rows.length === 100 }, { headers: { "Cache-Control": "private, no-store" } });
}
