import "server-only";

export type NotificationRoutePayload = {
  category: string;
  capability: { resource: string; action: string };
  sourceType: string;
  sourceId: string;
  flowType: "vmi" | "trading" | "supplies" | null;
  excludeUserId: string | null;
  title: string;
  body: string;
};

export type NotificationOutboxJob = {
  id: string;
  leaseOwner: string;
  payloadVersion: number;
  payload: unknown;
  attemptCount: number;
  maxAttempts: number;
};

export type NotificationOutboxDependencies = {
  claim(limit: number): Promise<NotificationOutboxJob[]>;
  isSourceActionable(payload: NotificationRoutePayload): Promise<boolean>;
  resolveRecipients(payload: NotificationRoutePayload): Promise<string[]>;
  insertNotifications(payload: NotificationRoutePayload, recipientIds: string[]): Promise<number>;
  complete(job: NotificationOutboxJob): Promise<void>;
  retry(job: NotificationOutboxJob, options: { code: string; delaySeconds: number }): Promise<void>;
  fail(job: NotificationOutboxJob, options: { code: string }): Promise<void>;
};

export type NotificationOutboxBatchResult = {
  claimed: number;
  delivered: number;
  suppressed: number;
  retried: number;
  failed: number;
};

const MAX_BATCH_SIZE = 100;
const MAX_RETRY_SECONDS = 3600;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EVENT_CONTRACTS: Record<string, { sourceType: string; resource: string; action: string }> = {
  approval_pending: { sourceType: "approval", resource: "fifo_override", action: "approve" },
  receiving_pending: { sourceType: "receiving", resource: "receiving", action: "confirm" },
  pick_pending: { sourceType: "inventory", resource: "pick_list", action: "execute" },
  dispatch_pending: { sourceType: "dispatch", resource: "dispatch", action: "execute" },
  quarantine: { sourceType: "inventory", resource: "inspection", action: "resolve" },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsePayload(value: unknown): NotificationRoutePayload | null {
  if (!isRecord(value) || !isRecord(value.capability)) return null;
  const { category, sourceType, sourceId, flowType, excludeUserId, title, body } = value;
  const { resource, action } = value.capability;
  const contract = typeof category === "string" ? EVENT_CONTRACTS[category] : undefined;
  if (
    typeof category !== "string" || !contract || category.length > 80 ||
    typeof sourceType !== "string" || !sourceType || sourceType.length > 80 ||
    typeof sourceId !== "string" || !UUID_PATTERN.test(sourceId) ||
    (flowType !== null && flowType !== "vmi" && flowType !== "trading" && flowType !== "supplies") ||
    (excludeUserId !== null && (typeof excludeUserId !== "string" || !UUID_PATTERN.test(excludeUserId))) ||
    typeof resource !== "string" || !resource || resource.length > 80 ||
    typeof action !== "string" || !action || action.length > 80 ||
    sourceType !== contract.sourceType || resource !== contract.resource || action !== contract.action ||
    typeof title !== "string" || !title || title.length > 160 ||
    typeof body !== "string" || !body || body.length > 500
  ) return null;
  return value as NotificationRoutePayload;
}

function retryDelay(attemptCount: number): number {
  const exponent = Math.min(Math.max(attemptCount - 1, 0), 10);
  return Math.min(30 * (2 ** exponent), MAX_RETRY_SECONDS);
}

/** Process a bounded batch of leased jobs. Side effects are idempotent in the DB. */
export async function runNotificationOutboxBatch(
  deps: NotificationOutboxDependencies,
  limit = 25,
): Promise<NotificationOutboxBatchResult> {
  const jobs = await deps.claim(Math.max(1, Math.min(Math.floor(limit), MAX_BATCH_SIZE)));
  const result: NotificationOutboxBatchResult = {
    claimed: jobs.length, delivered: 0, suppressed: 0, retried: 0, failed: 0,
  };

  for (const job of jobs) {
    const payload = job.payloadVersion === 1 ? parsePayload(job.payload) : null;
    if (!payload) {
      await deps.fail(job, { code: "invalid_notification_payload" });
      result.failed++;
      continue;
    }

    try {
      if (!await deps.isSourceActionable(payload)) {
        await deps.complete(job);
        result.suppressed++;
        continue;
      }
      const recipients = await deps.resolveRecipients(payload);
      if (recipients.length === 0) {
        await deps.complete(job);
        result.suppressed++;
        continue;
      }
      await deps.insertNotifications(payload, recipients);
      await deps.complete(job);
      result.delivered++;
    } catch {
      if (job.attemptCount >= job.maxAttempts) {
        await deps.fail(job, { code: "notification_delivery_failed" });
        result.failed++;
      } else {
        await deps.retry(job, {
          code: "notification_delivery_failed",
          delaySeconds: retryDelay(job.attemptCount),
        });
        result.retried++;
      }
    }
  }
  return result;
}
