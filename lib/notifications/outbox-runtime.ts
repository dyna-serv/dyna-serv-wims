import "server-only";

import { and, eq, gt, isNull, or, inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db/client";
import { notifications } from "@/lib/db/schema/notifications";
import { approvalRequests } from "@/lib/db/schema/approvals";
import { wrrDocuments } from "@/lib/db/schema/wrr";
import { pickLists } from "@/lib/db/schema/pick_lists";
import { inspectionCases } from "@/lib/db/schema/transfers";
import { systemSettings } from "@/lib/db/schema/system_settings";
import { resolveGlobalCapabilityAudience } from "@/lib/notifications/capability-audience";
import {
  runNotificationOutboxBatch,
  type NotificationOutboxDependencies,
  type NotificationOutboxJob,
} from "@/lib/notifications/outbox-worker";

type ClaimedRow = NotificationOutboxJob;

async function callRpc<T>(query: ReturnType<typeof sql>): Promise<T[]> {
  return await db.execute(query) as unknown as T[];
}

function jobParameters(job: NotificationOutboxJob) {
  return [job.id, job.leaseOwner] as const;
}

function dependencies(): NotificationOutboxDependencies {
  const leaseOwner = randomUUID();
  return {
    async claim(limit) {
      const rows = await callRpc<ClaimedRow>(sql`
        SELECT id, lease_owner AS "leaseOwner", payload_version AS "payloadVersion", payload,
          attempt_count AS "attemptCount", max_attempts AS "maxAttempts"
        FROM public.claim_notification_route_jobs(${limit}, ${leaseOwner})
      `);
      return rows;
    },
    async isSourceActionable(payload) {
      const now = new Date();
      switch (payload.category) {
        case "approval_pending": {
          const [row] = await db.select({ id: approvalRequests.id }).from(approvalRequests).where(and(
            eq(approvalRequests.id, payload.sourceId), eq(approvalRequests.status, "pending"),
            or(gt(approvalRequests.expiryAt, now), inArray(approvalRequests.approvalType, ["pick_list_initial_review", "pick_list_dispatch_review"])),
            isNull(approvalRequests.deletedAt),
          )).limit(1);
          return Boolean(row);
        }
        case "receiving_pending": {
          const [row] = await db.select({ id: wrrDocuments.id }).from(wrrDocuments).where(and(
            eq(wrrDocuments.id, payload.sourceId), eq(wrrDocuments.status, "staged_pending_arrival"),
          )).limit(1);
          return Boolean(row);
        }
        case "pick_pending": {
          const [row] = await db.select({ id: pickLists.id }).from(pickLists).where(and(
            eq(pickLists.id, payload.sourceId), eq(pickLists.status, "allocated"), isNull(pickLists.deletedAt),
          )).limit(1);
          return Boolean(row);
        }
        case "dispatch_pending": {
          const [row] = await db.select({ id: pickLists.id }).from(pickLists).where(and(
            eq(pickLists.id, payload.sourceId), eq(pickLists.status, "for_dispatch"), isNull(pickLists.deletedAt),
          )).limit(1);
          return Boolean(row);
        }
        case "quarantine": {
          const [setting] = await db.select({ value: systemSettings.value }).from(systemSettings)
            .where(eq(systemSettings.key, "general")).limit(1);
          const general = setting?.value as { alerts?: { qcQuarantineAlerts?: boolean } } | undefined;
          if (general?.alerts?.qcQuarantineAlerts === false) return false;
          const [row] = await db.select({ id: inspectionCases.id }).from(inspectionCases).where(and(
            eq(inspectionCases.sourceRefId, payload.sourceId), eq(inspectionCases.sourceRefType, "wrr_item"),
            eq(inspectionCases.contextType, "inbound"), eq(inspectionCases.status, "open"),
          )).limit(1);
          return Boolean(row);
        }
        default: return false;
      }
    },
    resolveRecipients(payload) {
      return resolveGlobalCapabilityAudience(payload.capability, payload.excludeUserId ?? undefined);
    },
    async insertNotifications(payload, recipientIds) {
      const rows = await db.insert(notifications).values(recipientIds.map((recipientUserId) => ({
        recipientUserId,
        category: payload.category,
        title: payload.title,
        body: payload.body,
        sourceType: payload.sourceType,
        sourceId: payload.sourceId,
        flowType: payload.flowType,
      }))).onConflictDoNothing().returning({ id: notifications.id });
      return rows.length;
    },
    async complete(job) {
      const [id, owner] = jobParameters(job);
      await callRpc(sql`SELECT public.complete_notification_route_job(${id}::uuid, ${owner})`);
    },
    async retry(job, options) {
      const [id, owner] = jobParameters(job);
      await callRpc(sql`SELECT public.retry_notification_route_job(${id}::uuid, ${owner}, ${options.code}, ${options.delaySeconds})`);
    },
    async fail(job, options) {
      const [id, owner] = jobParameters(job);
      await callRpc(sql`SELECT public.fail_notification_route_job(${id}::uuid, ${owner}, ${options.code})`);
    },
  };
}

export async function runNotificationOutbox(limit = 25) {
  return runNotificationOutboxBatch(dependencies(), limit);
}
