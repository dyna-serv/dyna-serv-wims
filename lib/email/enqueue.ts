import { createHmac, randomUUID } from "node:crypto";
import { createServiceRoleClient, createClient } from "@/lib/supabase/server";

export type EmailDeliveryEnvelope = {
  partyId: string;
  partyName: string;
  recipientEmail: string;
  recipientName: string | null;
  cc?: string[];
  subject: string;
  message: string;
  templateKey: string;
  templateVersion: string;
  templateCategory: string;
  attachments: Array<{ path: string; filename: string; contentType: string; size: number }>;
};

type EnqueueRecordInput = {
  partyId: string;
  templateKey: string;
  templateVersion: string;
  recipientHash: string;
  payloadPath: string;
  attachmentPaths: string[];
  idempotencyKey: string;
  correlationId: string;
};

type EnqueueDeps = {
  createId(): string;
  hashRecipient(email: string): Promise<string>;
  uploadPayload(path: string, payload: EmailDeliveryEnvelope): Promise<void>;
  enqueueRecord(input: EnqueueRecordInput): Promise<{ deliveryId: string }>;
  removePayload(path: string): Promise<void>;
};

const BUCKET = "email-attachments";

function productionDeps(): EnqueueDeps {
  return {
    createId: randomUUID,
    async hashRecipient(email) {
      const key = process.env.RATE_LIMIT_IDENTIFIER_SECRET;
      if (!key) throw new Error("Email delivery privacy configuration is unavailable.");
      return createHmac("sha256", key).update(email.trim().toLowerCase()).digest("hex");
    },
    async uploadPayload(path, payload) {
      const admin = createServiceRoleClient();
      const { error } = await admin.storage.from(BUCKET).upload(path, JSON.stringify(payload), {
        contentType: "application/json",
        upsert: false,
      });
      if (error) throw error;
    },
    async enqueueRecord(input) {
      const userClient = await createClient();
      const { data, error } = await userClient.rpc("enqueue_email_delivery", {
        p_party_id: input.partyId,
        p_template_key: input.templateKey,
        p_template_version: input.templateVersion,
        p_recipient_hash: input.recipientHash,
        p_payload_path: input.payloadPath,
        p_attachment_paths: input.attachmentPaths,
        p_idempotency_key: input.idempotencyKey,
        p_correlation_id: input.correlationId,
      });
      if (error || typeof data !== "string") throw error ?? new Error("Email enqueue was not confirmed.");
      return { deliveryId: data };
    },
    async removePayload(path) {
      const admin = createServiceRoleClient();
      const { error } = await admin.storage.from(BUCKET).remove([path]);
      if (error) throw error;
    },
  };
}

export async function enqueueEmailDelivery(
  envelope: EmailDeliveryEnvelope,
  request: { idempotencyKey: string; correlationId: string },
  deps: EnqueueDeps = productionDeps(),
): Promise<{ ok: true; deliveryId: string; status: "queued" } | { ok: false; error: string }> {
  const payloadPath = `${deps.createId()}/payload.json`;
  let uploaded = false;
  try {
    const recipientHash = await deps.hashRecipient(envelope.recipientEmail);
    await deps.uploadPayload(payloadPath, envelope);
    uploaded = true;
    const { deliveryId } = await deps.enqueueRecord({
      partyId: envelope.partyId,
      templateKey: envelope.templateKey,
      templateVersion: envelope.templateVersion,
      recipientHash,
      payloadPath,
      attachmentPaths: envelope.attachments.map((attachment) => attachment.path.startsWith(`${BUCKET}/`) ? attachment.path.slice(BUCKET.length + 1) : attachment.path),
      idempotencyKey: request.idempotencyKey,
      correlationId: request.correlationId,
    });
    return { ok: true, deliveryId, status: "queued" };
  } catch {
    if (uploaded) await deps.removePayload(payloadPath).catch(() => undefined);
    return { ok: false, error: "The email could not be queued. Your message is still available to try again." };
  }
}
