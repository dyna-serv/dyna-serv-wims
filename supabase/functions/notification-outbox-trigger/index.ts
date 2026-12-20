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
  const authorization = request.headers.get("authorization");
  const providedToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1] ?? null;
  if (!await validTrigger(providedToken, Deno.env.get("NOTIFICATION_OUTBOX_TRIGGER_AUTH_TOKEN"))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const baseUrl = Deno.env.get("NOTIFICATION_OUTBOX_APP_BASE_URL");
  const secret = Deno.env.get("NOTIFICATION_OUTBOX_SHARED_SECRET");
  if (!baseUrl || !secret) return Response.json({ error: "Trigger is not configured" }, { status: 500 });
  try {
    const target = new URL("/api/internal/notification-outbox", baseUrl);
    if (target.protocol !== "https:") return Response.json({ error: "HTTPS required" }, { status: 500 });
    const result = await fetch(target, {
      method: "POST",
      headers: { "x-notification-outbox-secret": secret },
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    return new Response(await result.text(), { status: result.status, headers: { "Content-Type": "application/json" } });
  } catch {
    return Response.json({ error: "Trigger failed" }, { status: 502 });
  }
});
