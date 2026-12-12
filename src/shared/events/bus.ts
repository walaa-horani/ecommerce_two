import { Queue, UnrecoverableError, Worker, type Job } from "bullmq";
import type { Redis } from "ioredis";
import type { DeliveryStatus } from "@/generated/prisma/client";
import { db } from "@/shared/db/prisma";
import { logger, scrub, withLogContext } from "@/shared/logger";
import { InvalidEventError, parseEvent, PermanentEventError, type AnyEvent } from "./contracts";
import { DEAD_LETTER_QUEUE, JOB_ATTEMPTS, queueNameFor, type ConsumerName } from "./subscriptions";

export type EventHandler = (event: AnyEvent) => Promise<void>;

async function markDelivery(eventId: string, consumer: ConsumerName, status: DeliveryStatus, attempts: number, lastError?: string) {
  await db().eventDelivery.upsert({
    where: { eventId_consumer: { eventId, consumer } },
    create: { eventId, consumer, status, attempts, lastError: lastError ?? null },
    update: { status, attempts, ...(lastError !== undefined ? { lastError } : {}) },
  });
}

/**
 * Run one event through a consumer's handler with validation, correlation
 * context and delivery tracking. Exported so tests can drive handlers
 * without Redis. Permanent failures are rethrown as UnrecoverableError.
 */
export async function processEventJob(consumer: ConsumerName, raw: unknown, attempt: number, handler: EventHandler): Promise<void> {
  let event: AnyEvent;
  try {
    event = parseEvent(raw);
  } catch (error) {
    logger.error("event.rejected_invalid", { consumer, error: scrub(String(error)) });
    throw new UnrecoverableError(error instanceof InvalidEventError ? error.message : "invalid event");
  }
  await withLogContext({ correlationId: event.correlationId, eventId: event.id, consumer }, async () => {
    await markDelivery(event.id, consumer, "PROCESSING", attempt);
    try {
      await handler(event);
    } catch (error) {
      if (error instanceof PermanentEventError) {
        logger.error("event.permanent_failure", { type: event.type, error: error.message });
        throw new UnrecoverableError(error.message);
      }
      logger.warn("event.handler_failed", { type: event.type, attempt, error: scrub(String(error)) });
      throw error;
    }
    await markDelivery(event.id, consumer, "PROCESSED", attempt);
    logger.info("event.processed", { type: event.type, attempt });
  });
}

/** Start a BullMQ worker for one consumer. Exhausted jobs are copied to the DLQ. */
export function startConsumer(consumer: ConsumerName, handler: EventHandler, connection: Redis, dlq: Queue): Worker {
  const worker = new Worker(
    queueNameFor(consumer),
    async (job: Job) => processEventJob(consumer, job.data, job.attemptsMade + 1, handler),
    { connection, concurrency: 10 },
  );

  worker.on("failed", (job, error) => {
    if (!job) return;
    const data = job.data as { id?: unknown; correlationId?: unknown; type?: unknown };
    const eventId = typeof data.id === "string" ? data.id : null;
    const correlationId = typeof data.correlationId === "string" ? data.correlationId : undefined;
    const exhausted = error instanceof UnrecoverableError || job.attemptsMade >= (job.opts.attempts ?? JOB_ATTEMPTS);
    const message = scrub(error.message);
    void withLogContext({ correlationId, eventId: eventId ?? undefined, consumer }, async () => {
      try {
        if (exhausted) {
          await dlq.add(
            "dead",
            { consumer, jobId: job.id, eventId, type: data.type, correlationId, error: message, failedAt: new Date().toISOString() },
            // job.id is the event id in every consumer queue, so qualify it by consumer.
            { jobId: `dlq__${consumer}__${job.id}`, removeOnComplete: false, removeOnFail: false },
          );
          if (eventId) await markDelivery(eventId, consumer, "DEAD", job.attemptsMade, message);
          logger.error("event.dead_lettered", { type: data.type, attempts: job.attemptsMade, error: message });
        } else if (eventId) {
          await markDelivery(eventId, consumer, "RETRYING", job.attemptsMade, message);
        }
      } catch (trackingError) {
        // BullMQ still keeps the failed job (removeOnFail: false), so it is not lost.
        logger.error("event.failure_tracking_failed", { error: scrub(String(trackingError)) });
      }
    });
  });

  worker.on("error", (error) => logger.error("worker.error", { consumer, error: scrub(String(error)) }));
  return worker;
}

export function createDeadLetterQueue(connection: Redis): Queue {
  return new Queue(DEAD_LETTER_QUEUE, { connection });
}
