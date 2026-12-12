import { Queue } from "bullmq";
import type { Redis } from "ioredis";
import { logger, scrub } from "@/shared/logger";
import { createRedis } from "@/shared/redis";
import { consumerNames, JOB_ATTEMPTS, JOB_BACKOFF, queueNameFor, type ConsumerName } from "./subscriptions";

/** The wire envelope: the full event contract, exactly as stored in the outbox. */
export type EventEnvelope = {
  id: string;
  type: string;
  version: number;
  occurredAt: string;
  correlationId: string;
  causationId: string | null;
  aggregateId: string;
  payload: unknown;
};

/** Where the relay sends events. The relay depends on this, not on BullMQ. */
export interface EventPublisher {
  /** False while the broker is unreachable: the relay then claims nothing. */
  isReady(): boolean;
  /** Resolves only after the broker acknowledged the event for every consumer. */
  publish(event: EventEnvelope, consumers: readonly ConsumerName[]): Promise<void>;
  close(): Promise<void>;
}

export class BrokerUnavailableError extends Error {
  constructor() {
    super("broker unavailable");
    this.name = "BrokerUnavailableError";
  }
}

/** Completed jobs stay this long, so a re-publish of the same event id is ignored by BullMQ. */
export const BROKER_DEDUPE_WINDOW_S = 24 * 3600;

export type ConsumerQueues = Map<ConsumerName, Queue>;

export function createConsumerQueues(connection: Redis): ConsumerQueues {
  return new Map(consumerNames.map((c) => [c, new Queue(queueNameFor(c), { connection })]));
}

/**
 * BullMQ publisher: one queue per consumer, jobId = event id. A job id is
 * unique per queue, so a duplicate publish (relay crash after publish, before
 * marking the row) is dropped by the broker while the job is retained, and by
 * the consumer's inbox (dedupe by event id) after that.
 *
 * Its own connection fails fast (no offline queue) so a Redis outage surfaces
 * as an error instead of a publish that hangs forever. Queues are created only
 * once the connection is ready (BullMQ needs Redis online at Queue creation).
 */
export function createBullPublisher(url?: string): EventPublisher {
  const connection = createRedis({ enableOfflineQueue: false, maxRetriesPerRequest: 1 }, url);
  let queues: ConsumerQueues | null = null;
  let lastQueueErrorLog = 0;

  const getQueues = (): ConsumerQueues => {
    if (!queues) {
      queues = createConsumerQueues(connection);
      for (const q of queues.values()) {
        // An EventEmitter "error" without a listener would crash the process.
        q.on("error", (error: Error) => {
          if (Date.now() - lastQueueErrorLog > 10_000) {
            lastQueueErrorLog = Date.now();
            logger.warn("relay.queue_error", { error: scrub(error.message) });
          }
        });
      }
    }
    return queues;
  };

  return {
    isReady: () => connection.status === "ready",

    async publish(event, consumers) {
      if (connection.status !== "ready") throw new BrokerUnavailableError();
      const all = getQueues();
      for (const consumer of consumers) {
        const queue = all.get(consumer);
        if (!queue) throw new Error(`no queue for consumer ${consumer}`);
        await queue.add(event.type, event, {
          jobId: event.id,
          attempts: JOB_ATTEMPTS,
          backoff: JOB_BACKOFF,
          removeOnComplete: { age: BROKER_DEDUPE_WINDOW_S },
          removeOnFail: false, // failed jobs are kept; nothing is silently dropped
        });
      }
    },

    async close() {
      if (queues) await Promise.allSettled([...queues.values()].map((q) => q.close()));
      if (connection.status === "ready") await connection.quit().catch(() => connection.disconnect());
      else connection.disconnect();
    },
  };
}
