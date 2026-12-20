import { timingSafeEqual } from "node:crypto";
import { runNotificationOutbox } from "@/lib/notifications/outbox-runtime";

export async function POST(request: Request): Promise<Response> {
  const expected = process.env.NOTIFICATION_OUTBOX_SHARED_SECRET;
  const provided = request.headers.get("x-notification-outbox-secret");
  if (!expected || !provided) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const expectedBytes = Buffer.from(expected);
  const providedBytes = Buffer.from(provided);
  if (expectedBytes.length !== providedBytes.length || !timingSafeEqual(expectedBytes, providedBytes)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runNotificationOutbox();
    return Response.json(result, { status: result.failed > 0 ? 503 : 200 });
  } catch (error) {
    console.error("[notification outbox] worker unavailable", error instanceof Error ? error.message : "Unknown failure");
    return Response.json({ error: "Worker unavailable" }, { status: 503 });
  }
}
