import type { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/shared/db/prisma";
import type { DomainEvent } from "./contracts";

/**
 * Transactional outbox: call with the SAME transaction client that performs
 * the state change. The relay publishes rows to BullMQ after commit.
 */
export async function writeOutbox(tx: Tx, events: readonly DomainEvent[]): Promise<void> {
  if (events.length === 0) return;
  // Set explicitly (UTC from the app) instead of relying on the column default,
  // which depends on the session time zone for `timestamp without time zone`.
  const now = new Date();
  await tx.outboxEvent.createMany({
    data: events.map((e) => ({
      createdAt: now,
      nextAttemptAt: now,
      id: e.id,
      type: e.type,
      version: e.version,
      aggregateId: e.aggregateId,
      correlationId: e.correlationId,
      causationId: e.causationId,
      occurredAt: new Date(e.occurredAt),
      payload: e.payload as Prisma.InputJsonValue,
    })),
  });
}
