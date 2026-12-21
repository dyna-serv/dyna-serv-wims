import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { generatedDocuments } from "@/lib/db/schema/documents";
import { inventoryCommitments } from "@/lib/db/schema/commitments";
import { getStorageClient } from "@/lib/supabase/storage";

interface RouteParams {
  params: Promise<{
    documentId: string;
  }>;
}

export async function GET(request: Request, { params }: RouteParams) {
  const { documentId } = await params;

  const resolver = await createPageResolver();
  const perm = await requirePermission(resolver, "documents.read");
  if (perm.kind !== "authorized") {
    return NextResponse.json(
      { error: "Forbidden: documents.read required" },
      { status: 403 },
    );
  }

  const [doc] = await db
    .select()
    .from(generatedDocuments)
    .where(eq(generatedDocuments.id, documentId))
    .limit(1);

  if (!doc) {
    return NextResponse.json(
      { error: "Document not found" },
      { status: 404 },
    );
  }

  if (doc.documentType.startsWith("vmi_")) {
    const financial = await requirePermission(resolver, "reporting.financial_read");
    if (financial.kind !== "authorized") {
      return NextResponse.json({ error: "You do not have access to this financial document." }, { status: 403 });
    }
  }

  // Pick-list and acknowledgement downloads are rendered from the immutable
  // committed pick-list source. Resolve the source once, then return PDF bytes.
  if (doc.documentType === "acknowledgement_receipt" || doc.documentType === "pick_list") {
    const [commitment] = await db
      .select({ pickListId: inventoryCommitments.pickListId })
      .from(inventoryCommitments)
      .where(eq(inventoryCommitments.id, doc.sourceId))
      .limit(1);
    if (!commitment) return NextResponse.json({ error: "The source pick list was not found." }, { status: 404 });
    const origin = new URL(request.url).origin;
    const path = doc.documentType === "pick_list" ? "work-order" : "receipt?download=1";
    return NextResponse.redirect(`${origin}/api/pick-lists/${commitment.pickListId}/${path}`);
  }

  if (doc.status !== "ready" || !doc.artifactPath) {
    return NextResponse.json({ error: "This document is not ready for download." }, { status: 409 });
  }

  const download = await (await getStorageClient()).from("generated-documents").download(doc.artifactPath);
  if (download.error) return NextResponse.json({ error: "The stored document could not be downloaded." }, { status: 502 });
  const body = await download.data.arrayBuffer();
  const disposition = new URL(request.url).searchParams.get("inline") === "1" ? "inline" : "attachment";
  return new NextResponse(body, {
    headers: {
      "Content-Type": doc.mimeType ?? "application/pdf",
      "Content-Disposition": `${disposition}; filename="${doc.documentNumber}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
