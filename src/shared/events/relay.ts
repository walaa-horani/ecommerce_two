import { Queue } from "bullmq";
import type { Redis } from "ioredis";
import { db } from "@/shared/db/prisma";
import { logger, scrub, withLogContext } from "@/shared/logger";
import {
  consumerNames,
  consumersFor,
  JOB_ATTEMPTS,
  JOB_BACKOFF,
  queueNameFor,
  type ConsumerName,
} from "./subscriptions";

export type ConsumerQueues = Map<ConsumerName, Queue>;

export function createConsumerQueues(connection: Redis): ConsumerQueues {
  return new Map(consumerNames.map((c) => [c, new Queue(queueNameFor(c), { connection })]));
}

/** Deterministic job id: BullMQ ignores a second add with the same id while the job exists. */
export const jobIdFor = (eventId: string, consumer: ConsumerName) => `${eventId}__${consumer}`;

/**
 * Publish one batch of unpublished outbox rows. Rows are locked with
 * FOR UPDATE SKIP LOCKED so several relays can run safely. If the commit
 * fails after enqueueing, rows are published again: delivery is
 * at-least-once and consumers dedupe by event id.
 */
export async function relayOnce(queues: ConsumerQueues, batchSize = 100): Promise<number> {
  return db().$transaction(
    async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "events"."outbox"
        WHERE "publishedAt" IS NULL
        ORDER BY "seq"
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED`;
      if (locked.length === 0) return 0;

      const rows = await tx.outboxEvent.findMany({
        where: { id: { in: locked.map((r) => r.id) } },
        orderBy: { seq: "asc" },
      });

      for (const row of rows) {
        const envelope = {
          id: row.id,
          type: row.type,
          version: row.version,
          occurredAt: row.occurredAt.toISOString(),
          correlationId: row.correlationId,
          causationId: row.causationId,
          aggregateId: row.aggregateId,
          payload: row.payload,
        };
        const consumers = consumersFor(row.type);
        if (consumers.length > 0) {
          await tx.eventDelivery.createMany({
            data: consumers.map((consumer) => ({ eventId: row.id, consumer })),
            skipDuplicates: true,
          });
        }
        for (const consumer of consumers) {
          const queue = queues.get(consumer);
          if (!queue) throw new Error(`no queue for consumer ${consumer}`);
          await queue.add(row.type, envelope, {
            jobId: jobIdFor(row.id, consumer),
            attempts: JOB_ATTEMPTS,
            backoff: JOB_BACKOFF,
            removeOnComplete: { age: 24 * 3600, count: 10_000 },
            removeOnFail: false, // failed jobs are kept; nothing is silently dropped
          });
        }
        withLogContext({ correlationId: row.correlationId, eventId: row.id }, () =>
          logger.info("event.published", { type: row.type, consumers }),
        );
      }

      await tx.outboxEvent.updateMany({
        where: { id: { in: rows.map((r) => r.id) } },
        data: { publishedAt: new Date(), publishError: null },
      });
      return rows.length;
    },
    { timeout: 30_000 },
  );
}

/** Poll the outbox until `signal` aborts. Busy batches loop immediately. */
export async function runRelay(queues: ConsumerQueues, signal: AbortSignal, idleMs = 250): Promise<void> {
  logger.info("relay.started");
  while (!signal.aborted) {
    try {
      const n = await relayOnce(queues);
      if (n === 0) await sleep(idleMs, signal);
    } catch (error) {
      logger.error("relay.batch_failed", { error: scrub(String(error)) });
      await sleep(2_000, signal);
    }
  }
  logger.info("relay.stopped");
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
  });
}
