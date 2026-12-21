// Relay the scheduled report request to the application. The Supabase gateway
// authenticates invocation. The application checks a separate shared secret.
const TARGET_PATH = "/api/internal/daily-inventory-report";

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
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  if (!await validTrigger(request.headers.get("x-wims-trigger-secret"), Deno.env.get("DAILY_INVENTORY_REPORT_TRIGGER_SECRET"))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const check = request.headers.get("x-wims-delivery-check");
  if (check !== null && check !== "readiness" && check !== "provider-test") {
    return Response.json({ error: "Invalid delivery check" }, { status: 400 });
  }
  const baseUrl = Deno.env.get("INVENTORY_REPORT_APP_BASE_URL");
  const secret = Deno.env.get("DAILY_INVENTORY_REPORT_SHARED_SECRET");
  if (!baseUrl || !secret) {
    console.error("[daily-inventory-report-trigger] Required configuration is missing.");
    return Response.json({ error: "Report trigger is not configured" }, { status: 500 });
  }
  try {
    const target = new URL(TARGET_PATH, baseUrl);
    if (target.protocol !== "https:") {
      return Response.json({ error: "Report trigger requires HTTPS" }, { status: 500 });
    }
    const response = await fetch(target, {
      method: "POST",
      headers: { "x-daily-inventory-report-secret": secret, ...(check ? { "x-wims-delivery-check": check } : {}) },
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) {
      console.error("[daily-inventory-report-trigger] Application returned", response.status);
    }
    return new Response(await response.text(), {
      status: response.status,
      headers: { "content-type": "application/json" },
    });
  } catch {
    console.error("[daily-inventory-report-trigger] Application request failed.");
    return Response.json({ error: "Report request failed" }, { status: 502 });
  }
});
