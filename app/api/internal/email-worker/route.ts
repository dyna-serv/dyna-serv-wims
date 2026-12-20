import { timingSafeEqual } from "node:crypto";
import { runEmailWorker } from "@/lib/email/worker";

export async function POST(request: Request): Promise<Response> {
  const expected = process.env.EMAIL_DELIVERY_WORKER_SHARED_SECRET;
  const provided = request.headers.get("x-email-delivery-worker-secret");
  if (!expected || !provided) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const expectedBytes = Buffer.from(expected);
  const providedBytes = Buffer.from(provided);
  if (expectedBytes.length !== providedBytes.length || !timingSafeEqual(expectedBytes, providedBytes)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const result = await runEmailWorker();
    return Response.json(result, { status: result.failed > 0 ? 503 : 200 });
  } catch (error) {
    console.error("[email worker] unavailable", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "Email worker unavailable" }, { status: 503 });
  }
}
