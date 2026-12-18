import "server-only";

import { createHash } from "node:crypto";
import type { createClient } from "@/lib/supabase/server";
import type {
  PolicyAcceptanceAction,
  PolicyAcceptanceContext,
  PolicyDocumentType,
} from "@/lib/db/schema/policy_documents";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export type PublishedPolicyDocument = {
  id: string;
  documentType: PolicyDocumentType;
  requiredAction: PolicyAcceptanceAction;
  version: string;
  effectiveAt: string;
  contentMarkdown: string;
  contentSourceUrl: string | null;
  contentSha256: string;
};

export class PolicyDocumentUnavailableError extends Error {
  constructor() {
    super("Required policy documents are not available. Ask your administrator for help.");
    this.name = "PolicyDocumentUnavailableError";
  }
}

function hasValidContentHash(document: PublishedPolicyDocument): boolean {
  const actual = createHash("sha256").update(document.contentMarkdown, "utf8").digest("hex");
  return actual === document.contentSha256;
}

export async function getCurrentPolicyDocuments(
  supabase: SupabaseServerClient,
  documentTypes: readonly PolicyDocumentType[],
): Promise<PublishedPolicyDocument[]> {
  if (!documentTypes.length) return [];
  const { data: pointers, error: pointerError } = await supabase
    .from("policy_document_current_versions")
    .select("document_type, policy_document_version_id")
    .in("document_type", [...documentTypes]);
  if (pointerError || !pointers || pointers.length !== documentTypes.length) {
    throw new PolicyDocumentUnavailableError();
  }

  const versionIds = pointers.map((pointer) => pointer.policy_document_version_id);
  const { data: rows, error: versionsError } = await supabase
    .from("policy_document_versions")
    .select("id, document_type, required_action, version, effective_at, content_markdown, content_source_url, content_sha256")
    .in("id", versionIds);
  if (versionsError || !rows || rows.length !== documentTypes.length) {
    throw new PolicyDocumentUnavailableError();
  }

  const byId = new Map(rows.map((row) => [row.id, row]));
  const documents = pointers.map((pointer) => {
    const row = byId.get(pointer.policy_document_version_id);
    if (!row || row.document_type !== pointer.document_type) throw new PolicyDocumentUnavailableError();
    const document: PublishedPolicyDocument = {
      id: row.id,
      documentType: row.document_type as PolicyDocumentType,
      requiredAction: row.required_action as PolicyAcceptanceAction,
      version: row.version,
      effectiveAt: row.effective_at,
      contentMarkdown: row.content_markdown,
      contentSourceUrl: row.content_source_url,
      contentSha256: row.content_sha256,
    };
    if (!hasValidContentHash(document) || Date.parse(document.effectiveAt) > Date.now()) {
      throw new PolicyDocumentUnavailableError();
    }
    return document;
  });

  return documentTypes.map((type) => {
    const document = documents.find((item) => item.documentType === type);
    if (!document) throw new PolicyDocumentUnavailableError();
    return document;
  });
}

export async function recordCurrentPolicyAcceptance(
  supabase: SupabaseServerClient,
  document: PublishedPolicyDocument,
  action: PolicyAcceptanceAction,
  context: PolicyAcceptanceContext,
): Promise<boolean> {
  if (action !== document.requiredAction) return false;
  const { error } = await supabase.rpc("record_policy_acceptance", {
    p_policy_document_version_id: document.id,
    p_action: action,
    p_context: context,
  });
  return !error;
}

export async function hasPolicyAcceptance(
  supabase: SupabaseServerClient,
  versionId: string,
  context: PolicyAcceptanceContext,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("user_policy_acceptances")
    .select("id")
    .eq("policy_document_version_id", versionId)
    .eq("context", context)
    .maybeSingle();
  return !error && Boolean(data?.id);
}
