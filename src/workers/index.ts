/**
 * Worker process (run with `pnpm worker`). Never imported by Next.js.
 * Composition root: starts the outbox relay and one BullMQ consumer per module.
 */
import { handleInventoryEvent } from "@/modules/inventory";
import { handleNotificationEvent } from "@/modules/notifications";
import { handleOrderEvent } from "@/modules/orders";
import { handlePaymentEvent } from "@/modules/payments";
import { disconnectDb } from "@/shared/db/prisma";
import { createDeadLetterQueue, startConsumer, type EventHandler } from "@/shared/events/bus";
import { createConsumerQueues, runRelay } from "@/shared/events/relay";
import type { ConsumerName } from "@/shared/events/subscriptions";
import { logger } from "@/shared/logger";
import { createRedis } from "@/shared/redis";

const handlers: Record<ConsumerName, EventHandler> = {
  inventory: handleInventoryEvent,
  orders: handleOrderEvent,
  payments: handlePaymentEvent,
  notifications: handleNotificationEvent,
};

async function main(): Promise<void> {
  const connection = createRedis();
  const queues = createConsumerQueues(connection);
  const dlq = createDeadLetterQueue(connection);
  const workers = (Object.keys(handlers) as ConsumerName[]).map((c) => startConsumer(c, handlers[c], connection, dlq));
  const stop = new AbortController();
  const relay = runRelay(queues, stop.signal);
  logger.info("workers.started", { consumers: Object.keys(handlers) });

  const shutdown = async (signal: string) => {
    logger.info("workers.stopping", { signal });
    stop.abort();
    await relay;
    await Promise.all(workers.map((w) => w.close()));
    await Promise.all([...queues.values(), dlq].map((q) => q.close()));
    await connection.quit();
    await disconnectDb();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error: unknown) => {
  logger.error("workers.crashed", { error: String(error) });
  process.exit(1);
});
