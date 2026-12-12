/**
 * Worker process (run with `pnpm worker`). Never imported by Next.js.
 * Composition root for two roles, both by default:
 *   relay     - outbox relay (DB -> BullMQ) + outbox retention   (`pnpm worker:relay`)
 *   consumers - one BullMQ consumer per module                    (`pnpm worker:consumers`)
 * Roles come from argv[2] (comma separated), so each can be scaled as its own process.
 */
import { z } from "zod";
import { handleInventoryEvent } from "@/modules/inventory";
import { handleNotificationEvent } from "@/modules/notifications";
import { handleOrderEvent } from "@/modules/orders";
import { handlePaymentEvent } from "@/modules/payments";
import { disconnectDb } from "@/shared/db/prisma";
import { createDeadLetterQueue, startConsumer, type EventHandler } from "@/shared/events/bus";
import { createBullPublisher } from "@/shared/events/publisher";
import { runRelay } from "@/shared/events/relay";
import { runRetention } from "@/shared/events/retention";
import type { ConsumerName } from "@/shared/events/subscriptions";
import { logger, scrub } from "@/shared/logger";
import { createRedis } from "@/shared/redis";

const handlers: Record<ConsumerName, EventHandler> = {
  inventory: handleInventoryEvent,
  orders: handleOrderEvent,
  payments: handlePaymentEvent,
  notifications: handleNotificationEvent,
};

const rolesSchema = z
  .string()
  .default("relay,consumers")
  .transform((s) => new Set(s.split(",").map((r) => r.trim()).filter(Boolean)))
  .pipe(z.set(z.enum(["relay", "consumers"])).min(1));

async function main(): Promise<void> {
  const roles = rolesSchema.parse(process.argv[2]);
  const stop = new AbortController();
  const closers: (() => Promise<unknown>)[] = [];
  const loops: Promise<void>[] = [];

  if (roles.has("consumers")) {
    const connection = createRedis();
    const dlq = createDeadLetterQueue(connection);
    const workers = (Object.keys(handlers) as ConsumerName[]).map((c) => startConsumer(c, handlers[c], connection, dlq));
    closers.push(async () => {
      await Promise.all(workers.map((w) => w.close()));
      await dlq.close();
      await connection.quit();
    });
  }

  if (roles.has("relay")) {
    const publisher = createBullPublisher();
    loops.push(runRelay(publisher, stop.signal), runRetention(stop.signal));
    closers.push(() => publisher.close());
  }

  logger.info("workers.started", { roles: [...roles] });

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info("workers.stopping", { signal });
    stop.abort();
    await Promise.all(loops); // relay finishes its batch and releases its leases
    for (const close of closers) {
      await close().catch((error: unknown) => logger.error("workers.close_failed", { error: scrub(String(error)) }));
    }
    await disconnectDb();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error: unknown) => {
  logger.error("workers.crashed", { error: scrub(String(error)) });
  process.exit(1);
});
