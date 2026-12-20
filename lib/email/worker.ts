import { randomUUID } from "node:crypto";
import { Resend } from "resend";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { generateBrandedEmailHtml } from "@/lib/notifications/email-composer-templates";
import type { EmailDeliveryEnvelope } from "./enqueue";

export type EmailWorkerJob = { id: string; attempt_count: number; max_attempts: number; payload: { delivery_id: string } };
export type EmailWorkerDelivery = { id: string; idempotency_key: string; payload_path: string; payload: EmailDeliveryEnvelope };
export type EmailWorkerDeps = {
  claim(workerId: string, limit: number): Promise<EmailWorkerJob[]>;
  load(deliveryId: string): Promise<EmailWorkerDelivery>;
  send(delivery: EmailWorkerDelivery): Promise<{ id: string }>;
  finish(input: { jobId: string; workerId: string; outcome: "sent" | "retry" | "failed"; providerEmailId?: string; retryAt?: string; errorCode?: string; errorSummary?: string }): Promise<boolean>;
  cleanup(payloadPath: string, attachmentPaths: string[]): Promise<void>;
  cleanupExpired?(): Promise<void>;
  now(): number;
  random(): number;
};

const BUCKET = "email-attachments";
const objectName = (path: string) => path.startsWith(`${BUCKET}/`) ? path.slice(BUCKET.length + 1) : path;

export function productionEmailWorkerDeps(): EmailWorkerDeps {
  const admin = createServiceRoleClient();
  return {
    async claim(workerId, limit) {
      const { data, error } = await admin.rpc("claim_email_jobs", { p_worker: workerId, p_limit: limit, p_lease_seconds: 300 });
      if (error) throw error;
      return (data ?? []) as EmailWorkerJob[];
    },
    async load(deliveryId) {
      const { data: row, error } = await admin.from("email_deliveries").select("id,idempotency_key,payload_path").eq("id", deliveryId).single();
      if (error || !row?.payload_path) throw Object.assign(new Error("delivery_payload_missing"), { code: "invalid_payload" });
      const { data: file, error: downloadError } = await admin.storage.from(BUCKET).download(row.payload_path);
      if (downloadError || !file) throw Object.assign(new Error("delivery_payload_unavailable"), { code: "invalid_payload" });
      let payload: EmailDeliveryEnvelope;
      try { payload = JSON.parse(await file.text()) as EmailDeliveryEnvelope; }
      catch { throw Object.assign(new Error("delivery_payload_invalid"), { code: "invalid_payload" }); }
      return { ...row, payload };
    },
    async send(delivery) {
      const payload = delivery.payload;
      const attachments = await Promise.all((payload.attachments ?? []).map(async (attachment) => {
        const { data, error } = await admin.storage.from(BUCKET).download(objectName(attachment.path));
        if (error || !data) throw Object.assign(new Error("attachment_unavailable"), { code: "invalid_payload" });
        const bytes = Buffer.from(await data.arrayBuffer());
        if (bytes.length !== attachment.size) throw Object.assign(new Error("attachment_size_mismatch"), { code: "invalid_payload" });
        return { filename: attachment.filename, content: bytes.toString("base64") };
      }));
      const html = generateBrandedEmailHtml({ partyName: payload.partyName, contactPerson: payload.recipientName, subject: payload.subject, templateCategory: payload.templateCategory, messageBody: payload.message, attachmentNames: payload.attachments.map((a) => a.filename) });
      const apiKey = process.env.RESEND_API_KEY;
      const from = process.env.RESEND_FROM_OPERATIONS;
      if (!apiKey || !from) throw Object.assign(new Error("Transactional email provider is not configured."), { status: 503, code: "provider_unavailable" });
      const resend = new Resend(apiKey);
      const { data, error } = await resend.emails.send({
        from,
        to: [payload.recipientEmail], cc: payload.cc?.length ? payload.cc : undefined,
        subject: payload.subject, html,
        attachments: attachments.length ? attachments : undefined,
      }, { idempotencyKey: delivery.idempotency_key });
      if (error || !data?.id) {
        const failure = new Error(error?.message ?? "email_provider_rejected");
        Object.assign(failure, { code: error?.name ?? "provider_error", status: error?.statusCode });
        throw failure;
      }
      return { id: data.id };
    },
    async finish(input) {
      const { data, error } = await admin.rpc("finish_email_job", {
        p_job_id: input.jobId, p_worker: input.workerId, p_outcome: input.outcome,
        p_provider_email_id: input.providerEmailId ?? null, p_error_code: input.errorCode ?? null,
        p_error_summary: input.errorSummary ?? null, p_retry_at: input.retryAt ?? null,
      });
      if (error) throw error;
      return data === true;
    },
    async cleanup(payloadPath, attachmentPaths) {
      const paths = [payloadPath, ...attachmentPaths.map(objectName)];
      const { error } = await admin.storage.from(BUCKET).remove(paths);
      if (error) throw error;
    },
    async cleanupExpired() {
      const { data, error } = await admin.rpc("list_expired_email_payloads", {});
      if (error) throw error;
      const paths = (data ?? []).map((row: { object_name: string }) => row.object_name).filter((name: string) => Boolean(name));
      for (let index = 0; index < paths.length; index += 100) {
        const { error: removeError } = await admin.storage.from(BUCKET).remove(paths.slice(index, index + 100));
        if (removeError) throw removeError;
      }
    },
    now: Date.now,
    random: Math.random,
  };
}

function isTransient(error: unknown, attempt: number): boolean {
  const status = Number((error as { status?: unknown } | null)?.status);
  const code = String((error as { code?: unknown } | null)?.code ?? "").toLowerCase();
  if (status === 429 || status >= 500 || /timeout|network|fetch|econn|temporar|rate/.test(code)) return true;
  if (status >= 400 || /invalid_payload|attachment_unavailable|delivery_payload_missing/.test(code)) return false;
  return attempt <= 1;
}

export async function runEmailWorker(deps: EmailWorkerDeps = productionEmailWorkerDeps(), workerId = `email-worker-${randomUUID()}`, limit = 10): Promise<{ claimed: number; sent: number; retried: number; failed: number }> {
  const jobs = await deps.claim(workerId, limit);
  const result = { claimed: jobs.length, sent: 0, retried: 0, failed: 0 };
  for (const job of jobs) {
    let delivery: EmailWorkerDelivery | undefined;
    try {
      delivery = await deps.load(job.payload.delivery_id);
      const provider = await deps.send(delivery);
      const accepted = await deps.finish({ jobId: job.id, workerId, outcome: "sent", providerEmailId: provider.id });
      if (!accepted) continue;
      result.sent++;
      try { await deps.cleanup(delivery.payload_path, delivery.payload.attachments.map((a) => a.path)); }
      catch (cleanupError) { console.error("[email worker] terminal object cleanup failed", cleanupError instanceof Error ? cleanupError.message : "unknown error"); }
    } catch (error) {
      const transient = isTransient(error, job.attempt_count);
      const retry = transient && job.attempt_count < job.max_attempts;
      const seconds = Math.min(30 * (2 ** Math.max(0, job.attempt_count - 1)) + deps.random() * 30, 3600);
      const accepted = await deps.finish({
        jobId: job.id, workerId, outcome: retry ? "retry" : "failed",
        retryAt: retry ? new Date(deps.now() + seconds * 1000).toISOString() : undefined,
        errorCode: String((error as { code?: unknown } | null)?.code ?? "email_worker_error").slice(0, 120),
        errorSummary: (error instanceof Error ? error.message : "Email processing failed.").slice(0, 500),
      });
      if (!accepted) continue;
      if (retry) result.retried++;
      else {
        result.failed++;
        if (delivery) {
          try { await deps.cleanup(delivery.payload_path, delivery.payload.attachments.map((a) => a.path)); }
          catch (cleanupError) { console.error("[email worker] terminal object cleanup failed", cleanupError instanceof Error ? cleanupError.message : "unknown error"); }
        }
      }
    }
  }
  if (deps.cleanupExpired) {
    try { await deps.cleanupExpired(); }
    catch (error) { console.error("[email worker] expired attachment cleanup failed", error instanceof Error ? error.message : "unknown error"); }
  }
  return result;
}
