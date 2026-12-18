const TARGET_PATH = "/api/internal/system-health-snapshot";

async function sameSecret(provided: string | null, expected: string | undefined): Promise<boolean> {
  if (!provided || !expected) return false;
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([provided, expected].map(async (value) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)))
  ));
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left[index]! ^ right[index]!;
  return difference === 0;
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  if (!await sameSecret(request.headers.get("x-wims-trigger-secret"), Deno.env.get("SYSTEM_HEALTH_SNAPSHOT_TRIGGER_SECRET"))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const baseUrl = Deno.env.get("SYSTEM_HEALTH_SNAPSHOT_APP_BASE_URL");
  const appSecret = Deno.env.get("SYSTEM_HEALTH_SNAPSHOT_SHARED_SECRET");
  if (!baseUrl || !appSecret) {
    console.error("[system-health-snapshot-trigger] Configuration unavailable");
    return Response.json({ error: "Health snapshot trigger is not configured" }, { status: 503 });
  }
  let target: URL;
  try { target = new URL(TARGET_PATH, baseUrl); } catch {
    return Response.json({ error: "Health snapshot trigger URL is invalid" }, { status: 503 });
  }
  if (target.protocol !== "https:" || target.pathname !== TARGET_PATH || target.search || target.hash) {
    return Response.json({ error: "Health snapshot trigger requires a fixed HTTPS URL" }, { status: 503 });
  }
  try {
    const response = await fetch(target, {
      method: "POST",
      headers: { "x-system-health-snapshot-secret": appSecret },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) console.error("[system-health-snapshot-trigger] App returned status", response.status);
    // Do not read or log the application body; it may change independently.
    return Response.json({ triggered: response.ok }, { status: response.ok ? 200 : 502 });
  } catch {
    console.error("[system-health-snapshot-trigger] App request failed");
    return Response.json({ error: "Health snapshot request failed" }, { status: 502 });
  }
});
