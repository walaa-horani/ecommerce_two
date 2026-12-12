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
  status: "pending" | "published" | "processing" | "retrying" | "processed" | "dead";
  orderId: string;
  correlationId: string;
  causationId: string | null;
  occurredAt: string;
  publishedAt: string | null;
  deliveries: DeliveryView[];
};

function overallStatus(publishedAt: Date | null, deliveries: { status: string }[]): EventView["status"] {
  if (!publishedAt) return "pending";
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
      deliveries: { select: { consumer: true, status: true, attempts: true, lastError: true, updatedAt: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    seq: r.seq.toString(),
    type: r.type,
    version: r.version,
    status: overallStatus(r.publishedAt, r.deliveries),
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
    db().outboxEvent.count({ where: { publishedAt: null } }),
    db().eventDelivery.count({ where: { status: "DEAD" } }),
    db().eventDelivery.count({ where: { status: "RETRYING" } }),
  ]);
  return { pending, dead, retrying };
}
