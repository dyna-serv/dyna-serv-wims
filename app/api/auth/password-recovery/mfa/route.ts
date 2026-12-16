import { createClient } from "@/lib/supabase/server";
import { getPasswordMfaState } from "@/lib/auth/password-mfa";

export async function GET(): Promise<Response> {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return Response.json({ error: "Sign in again to continue." }, { status: 401 });
  const state = await getPasswordMfaState(supabase);
  if (state.kind === "unavailable") return Response.json({ error: "MFA status is unavailable. Try again." }, { status: 503 });
  return Response.json(state, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request): Promise<Response> {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return Response.json({ error: "This request is unavailable." }, { status: 403 });
  }
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return Response.json({ error: "Sign in again to continue." }, { status: 401 });
  const state = await getPasswordMfaState(supabase);
  if (state.kind !== "challenge") return Response.json({ error: "This challenge is unavailable. Reload the page." }, { status: 403 });
  let input: { action?: unknown; factorId?: unknown; code?: unknown; challengeId?: unknown };
  try { input = await request.json(); } catch { return Response.json({ error: "Enter an authenticator code." }, { status: 400 }); }
  const factor = input && state.factors.find((item) => item.id === input.factorId);
  if (!factor) return Response.json({ error: "Choose a verified authenticator." }, { status: 400 });

  if (input.action === "send" && factor.type === "phone") {
    const { data, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: factor.id });
    if (challengeError || !data?.id) return Response.json({ error: "The code could not be sent. Try again." }, { status: 400 });
    return Response.json({ challengeId: data.id }, { headers: { "Cache-Control": "no-store" } });
  }
  if (typeof input.code !== "string" || !/^\d{6}$/.test(input.code)) {
    return Response.json({ error: "Enter the six-digit code." }, { status: 400 });
  }
  if (factor.type === "phone" && (typeof input.challengeId !== "string" || !input.challengeId)) {
    return Response.json({ error: "Send a new code before verifying." }, { status: 400 });
  }
  const { error: verifyError } = factor.type === "phone"
    ? await supabase.auth.mfa.verify({ factorId: factor.id, challengeId: input.challengeId as string, code: input.code })
    : await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: input.code });
  if (verifyError) return Response.json({ error: "The code could not be verified. Try a current code." }, { status: 400 });
  const verified = await getPasswordMfaState(supabase);
  if (verified.kind !== "ready") return Response.json({ error: "MFA verification could not be confirmed. Try again." }, { status: 503 });
  return Response.json({ ok: true });
}
