import { createClient } from "@/lib/supabase/server";
import { changeAccountPassword } from "@/lib/auth/change-account-password";

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return !!origin && origin === new URL(request.url).origin;
}

export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return Response.json({ error: "This request is unavailable." }, { status: 403 });
  let input: unknown;
  try { input = await request.json(); } catch {
    return Response.json({ error: "Enter a valid password." }, { status: 400 });
  }
  try {
    const result = await changeAccountPassword(input);
    if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
    return Response.json({ ok: true, sessionRevoked: result.sessionRevoked });
  } catch {
    return Response.json({ error: "Your password could not be changed. Try again or contact your administrator." }, { status: 503 });
  }
}

export async function DELETE(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return Response.json({ error: "This request is unavailable." }, { status: 403 });
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();
  if (error) return Response.json({ error: "Could not sign out. Try again." }, { status: 503 });
  return Response.json({ ok: true });
}
