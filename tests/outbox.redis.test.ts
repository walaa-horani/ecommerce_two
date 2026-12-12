/**
 * Relay guarantees that need a real broker (RUN_REDIS_TESTS=1, CI):
 * recovery after a Redis outage, and crash safety (publish, die before
 * marking, re-publish) deduped by the broker and by the consumer inbox.
 */
import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { priceItems } from "@/modules/catalog";
import { handleInventoryEvent } from "@/modules/inventory";
import { placeOrder } from "@/modules/orders";
import { db, disconnectDb } from "@/shared/db/prisma";
import { processEventJob } from "@/shared/events/bus";
import { createBullPublisher, createConsumerQueues, type ConsumerQueues, type EventPublisher } from "@/shared/events/publisher";
import { claimBatch, relayOnce, relayOptions, toEnvelope } from "@/shared/events/relay";
import { consumersFor } from "@/shared/events/subscriptions";
import { createRedis } from "@/shared/redis";
import { hasDb, resetDb, seedProduct } from "./helpers/db";

const enabled = hasDb && process.env.RUN_REDIS_TESTS === "1" && Boolean(process.env.REDIS_URL);

async function until(cond: () => boolean, timeoutMs = 10_000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function checkout() {
  await placeOrder({
    sessionId: "r".repeat(43),
    idempotencyKey: randomUUID(),
    correlationId: randomUUID(),
    email: "redis@example.com",
    cart: await priceItems([{ sku: "RDS-1", quantity: 2 }]),
  });
  return db().outboxEvent.findFirstOrThrow({ where: { type: "OrderPlaced" } });
}

describe.skipIf(!enabled)("outbox relay on a real broker", () => {
  let inspect: Redis;
  let queues: ConsumerQueues;
  let publisher: EventPublisher;

  beforeAll(async () => {
    inspect = createRedis();
    queues = createConsumerQueues(inspect);
    publisher = createBullPublisher();
    await until(() => publisher.isReady());
  });
  beforeEach(async () => {
    await Promise.all([...queues.values()].map((q) => q.obliterate({ force: true })));
    await resetDb();
    await seedProduct({ sku: "RDS-1", priceMinor: 900, stock: 10 });
  });
  afterAll(async () => {
    await publisher.close();
    await Promise.all([...queues.values()].map((q) => q.close()));
    await inspect.quit();
    await disconnectDb();
  });

  it("a row left PENDING during an outage is published once Redis is back", async () => {
    const dead = createBullPublisher("redis://127.0.0.1:1");
    try {
      const row = await checkout();
      expect((await relayOnce(dead, relayOptions({ relayId: "down" }))).brokerUnavailable).toBe(true);
      expect(await db().outboxEvent.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "PENDING", attempts: 0 });

      const r = await relayOnce(publisher, relayOptions({ relayId: "up" }));
      expect(r.published).toBe(1);
      expect(await db().outboxEvent.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "PUBLISHED", attempts: 1 });
      // jobId is the event id in every subscribed queue.
      for (const consumer of consumersFor("OrderPlaced")) {
        expect(await queues.get(consumer)!.getJob(row.id)).toBeTruthy();
      }
    } finally {
      await dead.close();
    }
  });

  it("crash after publish, before mark: re-published once, broker and consumer both dedupe", async () => {
    const row = await checkout();

    // Relay "crashy" claims and publishes, then dies before marking the row.
    const [claimed] = await claimBatch({ relayId: "crashy", batchSize: 10, leaseMs: 60_000 });
    expect(claimed?.id).toBe(row.id);
    await publisher.publish(toEnvelope(claimed!), consumersFor(claimed!.type));
    // Its lease runs out (process gone).
    await db().outboxEvent.update({ where: { id: row.id }, data: { claimedUntil: new Date(Date.now() - 1_000) } });

    // Another relay reclaims and publishes the same event id again.
    const r = await relayOnce(publisher, relayOptions({ relayId: "survivor" }));
    expect(r).toMatchObject({ claimed: 1, published: 1 });
    expect(await db().outboxEvent.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "PUBLISHED", claimedBy: null });

    // Broker: one job per consumer queue, not two. ("waiting" is an alias of
    // "wait" in BullMQ and would count the same list twice, so it is not listed.)
    const inventory = queues.get("inventory")!;
    expect(await inventory.getJobCountByTypes("wait", "active", "completed", "failed", "delayed", "prioritized")).toBe(1);
    expect((await inventory.getJob(row.id))?.id).toBe(row.id);

    // Consumer: even if a duplicate is delivered (e.g. after the dedupe window), the effect happens once.
    const envelope = toEnvelope(claimed!);
    await processEventJob("inventory", envelope, 1, handleInventoryEvent);
    await processEventJob("inventory", envelope, 1, handleInventoryEvent);
    expect(await db().reservation.count()).toBe(1);
    expect(await db().stockLevel.findUniqueOrThrow({ where: { sku: "RDS-1" } })).toMatchObject({ available: 8, reserved: 2 });
    expect(await db().outboxEvent.count({ where: { type: "StockReserved" } })).toBe(1);
  });
});
