import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AssistantAudienceForbiddenError, resolveAssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import {
  getCurrentPolicyDocuments,
  hasPolicyAcceptance,
  PolicyDocumentUnavailableError,
  recordCurrentPolicyAcceptance,
} from "@/lib/policy-documents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function assistantAudienceError(): Promise<NextResponse | null> {
  try {
    const assistantAuth = await resolveAssistantAuthorization();
    if (!assistantAuth) return NextResponse.json({ error: "Sign in to use the assistant." }, { status: 401 });
    return null;
  } catch (error) {
    if (error instanceof AssistantAudienceForbiddenError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: "WIMS access could not be checked. Try again later." }, { status: 503 });
  }
}

export async function GET() {
  const audienceError = await assistantAudienceError();
  if (audienceError) return audienceError;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return NextResponse.json({ error: "Sign in to use the assistant." }, { status: 401 });
  }
  try {
    const [document] = await getCurrentPolicyDocuments(supabase, ["ai_disclosure"]);
    if (!document) return NextResponse.json({ error: "The AI disclosure is not available yet." }, { status: 503 });
    const acknowledged = await hasPolicyAcceptance(supabase, document.id, "ai_first_use");
    return NextResponse.json({ document, acknowledged });
  } catch (error) {
    if (!(error instanceof PolicyDocumentUnavailableError)) {
      console.error("[ai/disclosure] current disclosure unavailable");
    }
    return NextResponse.json({ error: "The AI disclosure is not available yet." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const audienceError = await assistantAudienceError();
  if (audienceError) return audienceError;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return NextResponse.json({ error: "Sign in to use the assistant." }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Review the current disclosure and try again." }, { status: 400 });
  }
  if (!body || typeof body !== "object" ||
    typeof (body as { versionId?: unknown }).versionId !== "string" ||
    (body as { confirmed?: unknown }).confirmed !== true) {
    return NextResponse.json({ error: "Review the current disclosure and try again." }, { status: 400 });
  }

  try {
    const [document] = await getCurrentPolicyDocuments(supabase, ["ai_disclosure"]);
    if (!document || document.id !== (body as { versionId: string }).versionId) {
      return NextResponse.json({ error: "The AI disclosure changed. Review the current version and try again." }, { status: 409 });
    }
    const recorded = await recordCurrentPolicyAcceptance(
      supabase,
      document,
      document.requiredAction,
      "ai_first_use",
    );
    if (!recorded) {
      return NextResponse.json({ error: "Your acknowledgment could not be recorded. Try again later." }, { status: 503 });
    }
    return NextResponse.json({ acknowledged: true });
  } catch (error) {
    if (!(error instanceof PolicyDocumentUnavailableError)) {
      console.error("[ai/disclosure] acknowledgment failed");
    }
    return NextResponse.json({ error: "Your acknowledgment could not be recorded. Try again later." }, { status: 503 });
  }
}
