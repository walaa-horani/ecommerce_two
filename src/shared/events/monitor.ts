import type { OutboxStatus } from "@/generated/prisma/client";
import { db } from "@/shared/db/prisma";
import { scrub } from "@/shared/logger";

/**
 * Read model for /admin/events. Returns metadata ONLY: payloads are never
 * selected, so PII (e.g. contact email) cannot leak to the admin UI.
 */
export type DeliveryView = {
  consumer: string;
  status: string;
  attempts: number;
  lastError: string | null;
  updatedAt: string;
};

export type EventView = {
  id: string;
  seq: string;
  type: string;
  version: number;
  status: "pending" | "failed" | "published" | "processing" | "retrying" | "processed" | "dead";
  publishAttempts: number;
  orderId: string;
  correlationId: string;
  causationId: string | null;
  occurredAt: string;
  publishedAt: string | null;
  deliveries: DeliveryView[];
};

function overallStatus(outboxStatus: OutboxStatus, deliveries: { status: string }[]): EventView["status"] {
  if (outboxStatus === "FAILED") return "failed";
  if (outboxStatus === "PENDING") return "pending";
  if (deliveries.length === 0) return "published";
  const s = deliveries.map((d) => d.status);
  if (s.includes("DEAD")) return "dead";
  if (s.includes("RETRYING")) return "retrying";
  if (s.every((x) => x === "PROCESSED")) return "processed";
  return "processing";
}

export async function listEvents(opts: { correlationId?: string; limit?: number } = {}): Promise<EventView[]> {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
  const rows = await db().outboxEvent.findMany({
    where: opts.correlationId ? { correlationId: opts.correlationId } : undefined,
    orderBy: { seq: opts.correlationId ? "asc" : "desc" },
    take: limit,
    select: {
      id: true,
      seq: true,
      type: true,
      version: true,
      aggregateId: true,
      correlationId: true,
      causationId: true,
      occurredAt: true,
      publishedAt: true,
      status: true,
      attempts: true,
      deliveries: { select: { consumer: true, status: true, attempts: true, lastError: true, updatedAt: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    seq: r.seq.toString(),
    type: r.type,
    version: r.version,
    status: overallStatus(r.status, r.deliveries),
    publishAttempts: r.attempts,
    orderId: r.aggregateId,
    correlationId: r.correlationId,
    causationId: r.causationId,
    occurredAt: r.occurredAt.toISOString(),
    publishedAt: r.publishedAt?.toISOString() ?? null,
    deliveries: r.deliveries.map((d) => ({
      consumer: d.consumer,
      status: d.status.toLowerCase(),
      attempts: d.attempts,
      lastError: d.lastError ? scrub(d.lastError, 300) : null,
      updatedAt: d.updatedAt.toISOString(),
    })),
  }));
}

export async function eventStats(): Promise<{ pending: number; dead: number; retrying: number }> {
  const [pending, dead, retrying] = await Promise.all([
    db().outboxEvent.count({ where: { status: "PENDING" } }),
    db().eventDelivery.count({ where: { status: "DEAD" } }),
    db().eventDelivery.count({ where: { status: "RETRYING" } }),
  ]);
  return { pending, dead, retrying };
}

export type FailedOutboxRow = {
  id: string;
  type: string;
  orderId: string;
  correlationId: string;
  attempts: number;
  lastError: string | null;
  lastAttemptAt: string | null;
};

export type OutboxMetrics = {
  pending: number;
  failed: number;
  published24h: number;
  /** Age of the oldest PENDING row (publish lag), null when nothing is pending. */
  oldestPendingAgeMs: number | null;
  publishedLastMinute: number;
  /** Average per minute over the last 5 minutes. */
  publishRatePerMin5m: number;
  latestFailed: FailedOutboxRow[];
  generatedAt: string;
};

/**
 * Outbox health. Every count is served by an index: the partial indexes on
 * status PENDING / FAILED, and (publishedAt, seq) for the time windows.
 * Constants are inlined (not bound) so the planner can match the partial
 * index predicates. Payloads are never selected.
 */
async function computeOutboxMetrics(): Promise<OutboxMetrics> {
  const [[agg], failedRows] = await Promise.all([
    db().$queryRaw<{
      pending: number;
      failed: number;
      published24h: number;
      published1m: number;
      published5m: number;
      oldestPendingAgeMs: number | null;
    }[]>`
      SELECT
        (SELECT count(*) FROM "events"."outbox" WHERE "status" = 'PENDING')::int AS "pending",
        (SELECT count(*) FROM "events"."outbox" WHERE "status" = 'FAILED')::int AS "failed",
        (SELECT count(*) FROM "events"."outbox" WHERE "publishedAt" >= (now() AT TIME ZONE 'UTC') - interval '24 hours')::int AS "published24h",
        (SELECT count(*) FROM "events"."outbox" WHERE "publishedAt" >= (now() AT TIME ZONE 'UTC') - interval '1 minute')::int AS "published1m",
        (SELECT count(*) FROM "events"."outbox" WHERE "publishedAt" >= (now() AT TIME ZONE 'UTC') - interval '5 minutes')::int AS "published5m",
        (SELECT (EXTRACT(EPOCH FROM ((now() AT TIME ZONE 'UTC') - o."createdAt")) * 1000)::float8
           FROM "events"."outbox" o WHERE o."status" = 'PENDING' ORDER BY o."seq" LIMIT 1) AS "oldestPendingAgeMs"`,
    db().outboxEvent.findMany({
      where: { status: "FAILED" },
      orderBy: { seq: "desc" },
      take: 10,
      select: { id: true, type: true, aggregateId: true, correlationId: true, attempts: true, lastError: true, lastAttemptAt: true },
    }),
  ]);
  return {
    pending: agg?.pending ?? 0,
    failed: agg?.failed ?? 0,
    published24h: agg?.published24h ?? 0,
    oldestPendingAgeMs: agg?.oldestPendingAgeMs == null ? null : Math.max(0, Math.round(agg.oldestPendingAgeMs)),
    publishedLastMinute: agg?.published1m ?? 0,
    publishRatePerMin5m: Math.round(((agg?.published5m ?? 0) / 5) * 10) / 10,
    latestFailed: failedRows.map((r) => ({
      id: r.id,
      type: r.type,
      orderId: r.aggregateId,
      correlationId: r.correlationId,
      attempts: r.attempts,
      lastError: r.lastError ? scrub(r.lastError, 300) : null,
      lastAttemptAt: r.lastAttemptAt?.toISOString() ?? null,
    })),
    generatedAt: new Date().toISOString(),
  };
}

const METRICS_TTL_MS = 3_000;
let metricsCache: { at: number; value: Promise<OutboxMetrics> } | null = null;

/**
 * Cached for a few seconds and single-flight: any number of open admin tabs
 * cost at most one set of queries per TTL.
 */
export function outboxMetrics(): Promise<OutboxMetrics> {
  if (metricsCache && Date.now() - metricsCache.at < METRICS_TTL_MS) return metricsCache.value;
  const value = computeOutboxMetrics();
  metricsCache = { at: Date.now(), value };
  value.catch(() => {
    if (metricsCache?.value === value) metricsCache = null; // do not cache failures
  });
  return value;
}
