/**
 * End-to-end: outbox relay -> BullMQ -> consumer workers -> DLQ, on real Redis.
 * Runs only when RUN_REDIS_TESTS=1 (CI), because it obliterates the event queues.
 */
import { randomUUID } from "node:crypto";
import type { Queue, Worker } from "bullmq";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { priceItems } from "@/modules/catalog";
import { MockPaymentProvider, setPaymentProvider } from "@/modules/payments";
import { placeOrder } from "@/modules/orders";
import { db, disconnectDb } from "@/shared/db/prisma";
import { createDeadLetterQueue, startConsumer } from "@/shared/events/bus";
import { createEvent } from "@/shared/events/contracts";
import { writeOutbox } from "@/shared/events/outbox";
import { createConsumerQueues, runRelay, type ConsumerQueues } from "@/shared/events/relay";
import { consumerNames } from "@/shared/events/subscriptions";
import { createRedis } from "@/shared/redis";
import { hasDb, resetDb, seedProduct } from "./helpers/db";
import { handlers } from "./helpers/pipeline";

const enabled = hasDb && process.env.RUN_REDIS_TESTS === "1" && Boolean(process.env.REDIS_URL);

async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, timeoutMs = 20_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error("timed out waiting for condition");
    await new Promise((r) => setTimeout(r, 100));
  }
}

describe.skipIf(!enabled)("relay + BullMQ pipeline", () => {
  let connection: Redis;
  let queues: ConsumerQueues;
  let dlq: Queue;
  let workers: Worker[] = [];
  const stop = new AbortController();
  let relay: Promise<void>;

  beforeAll(async () => {
    await resetDb();
    await seedProduct({ sku: "E2E-1", priceMinor: 2500, stock: 5 });
    setPaymentProvider(new MockPaymentProvider({ mode: "success", failureRate: 0, delayMs: 0 }));
    connection = createRedis();
    queues = createConsumerQueues(connection);
    dlq = createDeadLetterQueue(connection);
    await Promise.all([...queues.values(), dlq].map((q) => q.obliterate({ force: true })));
    workers = consumerNames.map((c) => startConsumer(c, handlers[c], connection, dlq));
    relay = runRelay(queues, stop.signal, 50);
  });

  afterAll(async () => {
    stop.abort();
    await relay;
    await Promise.all(workers.map((w) => w.close()));
    await Promise.all([...queues.values(), dlq].map((q) => q.close()));
    await connection.quit();
    setPaymentProvider(null);
    await disconnectDb();
  });

  it("drives an order to CONFIRMED and records every delivery as processed", async () => {
    const correlationId = randomUUID();
    await placeOrder({
      sessionId: "e".repeat(43),
      idempotencyKey: randomUUID(),
      correlationId,
      email: "e2e@example.com",
      cart: await priceItems([{ sku: "E2E-1", quantity: 1 }]),
    });
    await waitFor(async () => (await db().order.findFirst({ where: { status: "CONFIRMED" } })) ?? null);
    await waitFor(async () => (await db().eventDelivery.count({ where: { status: { not: "PROCESSED" } } })) === 0);
    const events = await db().outboxEvent.findMany({ where: { correlationId } });
    expect(events.every((e) => e.publishedAt !== null)).toBe(true);
    expect(events).toHaveLength(7);
  });

  it("dead-letters an event whose transition is invalid, without retrying it", async () => {
    const order = await db().order.findFirstOrThrow({ where: { status: "CONFIRMED" } });
    const poison = createEvent("StockCommitted", { orderId: order.id }, { correlationId: randomUUID(), aggregateId: order.id });
    await db().$transaction((tx) => writeOutbox(tx, [poison]));
    const dead = await waitFor(() =>
      db().eventDelivery.findFirst({ where: { eventId: poison.id, consumer: "orders", status: "DEAD" } }),
    );
    expect(dead.attempts).toBe(1);
    expect(dead.lastError).toContain("invalid order transition");
    await waitFor(async () => (await dlq.getJobCountByTypes("waiting", "wait")) >= 1);
    expect((await db().order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("CONFIRMED");
  });
});
