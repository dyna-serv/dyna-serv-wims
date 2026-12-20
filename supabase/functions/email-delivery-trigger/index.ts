// Supabase Cron relay for the transactional email worker. It authenticates the
// scheduled request separately from the app-to-worker shared secret.
async function equalSecret(provided: string | null, expected: string | undefined): Promise<boolean> {
  if (!provided || !expected) return false;
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([provided, expected].map(async (value) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)))
  ));
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  if (!await equalSecret(request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null, Deno.env.get("EMAIL_DELIVERY_TRIGGER_AUTH_TOKEN"))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const baseUrl = Deno.env.get("EMAIL_DELIVERY_APP_BASE_URL");
  const workerSecret = Deno.env.get("EMAIL_DELIVERY_WORKER_SHARED_SECRET");
  if (!baseUrl || !workerSecret) return Response.json({ error: "Trigger is not configured" }, { status: 500 });
  try {
    const target = new URL("/api/internal/email-worker", baseUrl);
    if (target.protocol !== "https:") return Response.json({ error: "HTTPS required" }, { status: 500 });
    const result = await fetch(target, {
      method: "POST", headers: { "x-email-delivery-worker-secret": workerSecret },
      redirect: "error", signal: AbortSignal.timeout(30000),
    });
    return new Response(await result.text(), { status: result.status, headers: { "Content-Type": "application/json" } });
  } catch {
    return Response.json({ error: "Email delivery trigger failed" }, { status: 502 });
  }
});
