// Supabase gateway authenticates the scheduled invocation. The app verifies
// a separate shared secret before processing any jobs.
async function validTrigger(provided: string | null, expected: string | undefined): Promise<boolean> {
  if (!provided || !expected) return false;
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([provided, expected].map(async (value) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)))
  ));
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  if (!await validTrigger(request.headers.get("x-wims-trigger-secret"), Deno.env.get("PERSONAL_NOTIFICATION_EMAIL_TRIGGER_SECRET"))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const check = request.headers.get("x-wims-delivery-check");
  if (check !== null && check !== "readiness" && check !== "provider-test") {
    return Response.json({ error: "Invalid delivery check" }, { status: 400 });
  }
  const baseUrl = Deno.env.get("PERSONAL_NOTIFICATION_EMAIL_APP_BASE_URL");
  const secret = Deno.env.get("PERSONAL_NOTIFICATION_EMAIL_SHARED_SECRET");
  if (!baseUrl || !secret) return Response.json({ error: "Trigger is not configured" }, { status: 500 });
  try {
    const target = new URL("/api/internal/personal-notification-email", baseUrl);
    if (target.protocol !== "https:") return Response.json({ error: "HTTPS required" }, { status: 500 });
    const result = await fetch(target, {
      method: "POST", headers: { "x-personal-notification-email-secret": secret, ...(check ? { "x-wims-delivery-check": check } : {}) },
      redirect: "error", signal: AbortSignal.timeout(30000),
    });
    return new Response(await result.text(), { status: result.status, headers: { "Content-Type": "application/json" } });
  } catch {
    return Response.json({ error: "Trigger failed" }, { status: 502 });
  }
});
