/**
 * Transactional outbox + relay guarantees that need only Postgres:
 * atomicity of the business write and its event, relay concurrency and
 * per-aggregate ordering, and checkout/relay behaviour while the broker is down.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { priceItems } from "@/modules/catalog";
import { placeOrder } from "@/modules/orders";
import { db, disconnectDb } from "@/shared/db/prisma";
import { createEvent } from "@/shared/events/contracts";
import { writeOutbox } from "@/shared/events/outbox";
import { BrokerUnavailableError, createBullPublisher, type EventEnvelope, type EventPublisher } from "@/shared/events/publisher";
import { claimBatch, relayOnce, relayOptions } from "@/shared/events/relay";
import { requeueFailed } from "@/shared/events/requeue";
import { hasDb, resetDb, seedProduct } from "./helpers/db";

const SESSION = "x".repeat(43);

async function checkout(email = "buyer@example.com") {
  return placeOrder({
    sessionId: SESSION,
    idempotencyKey: randomUUID(),
    correlationId: randomUUID(),
    email,
    cart: await priceItems([{ sku: "OBX-1", quantity: 1 }]),
  });
}

/** In-memory publisher that records every publish (and can be told to fail). */
class RecordingPublisher implements EventPublisher {
  published: { id: string; aggregateId: string; relayTag: string }[] = [];
  ready = true;
  failWith: Error | null = null;
  constructor(private readonly relayTag = "r") {}
  isReady() { return this.ready; }
  async publish(event: EventEnvelope) {
    await new Promise((r) => setTimeout(r, Math.random() * 3)); // interleave concurrent relays
    if (this.failWith) throw this.failWith;
    this.published.push({ id: event.id, aggregateId: event.aggregateId, relayTag: this.relayTag });
  }
  async close() {}
}

async function writeChain(aggregateId: string, n: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const e = createEvent("OrderPaid", { orderId: aggregateId }, { correlationId: randomUUID(), aggregateId });
    await db().$transaction((tx) => writeOutbox(tx, [e])); // separate txs: seq order == write order
    ids.push(e.id);
  }
  return ids;
}

describe.skipIf(!hasDb)("transactional outbox", () => {
  beforeEach(async () => {
    await resetDb();
    await seedProduct({ sku: "OBX-1", priceMinor: 1000, stock: 100 });
  });
  afterAll(() => disconnectDb());

  describe("atomicity", () => {
    it("if the transaction fails, neither the order nor its outbox row exists", async () => {
      await db().$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION "events"."test_reject_order_placed"() RETURNS trigger AS $$
        BEGIN
          IF NEW."type" = 'OrderPlaced' THEN RAISE EXCEPTION 'outbox insert rejected by test'; END IF;
          RETURN NEW;
        END $$ LANGUAGE plpgsql`);
      await db().$executeRawUnsafe(`
        CREATE TRIGGER "test_reject_order_placed" BEFORE INSERT ON "events"."outbox"
        FOR EACH ROW EXECUTE FUNCTION "events"."test_reject_order_placed"()`);
      try {
        await expect(checkout()).rejects.toThrow();
        expect(await db().order.count()).toBe(0);
        expect(await db().orderLine.count()).toBe(0);
        expect(await db().outboxEvent.count()).toBe(0);
      } finally {
        await db().$executeRawUnsafe(`DROP TRIGGER IF EXISTS "test_reject_order_placed" ON "events"."outbox"`);
        await db().$executeRawUnsafe(`DROP FUNCTION IF EXISTS "events"."test_reject_order_placed"()`);
      }
    });

    it("if it commits, the order and its PENDING OrderPlaced row both exist", async () => {
      await checkout();
      const order = await db().order.findFirstOrThrow();
      const rows = await db().outboxEvent.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ type: "OrderPlaced", aggregateId: order.id, correlationId: order.correlationId, status: "PENDING", attempts: 0 });
    });
  });

  describe("relay concurrency", () => {
    it("two relays never claim the same row", async () => {
      for (let a = 0; a < 30; a++) await writeChain(randomUUID(), 1);
      const [a, b] = await Promise.all([
        claimBatch({ relayId: "A", batchSize: 20, leaseMs: 30_000 }),
        claimBatch({ relayId: "B", batchSize: 20, leaseMs: 30_000 }),
      ]);
      const ids = [...a, ...b].map((r) => r.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.length).toBe(30);
    });

    it("two relays publish every row exactly once, in seq order per aggregate", async () => {
      const chains = new Map<string, string[]>();
      for (let a = 0; a < 20; a++) {
        const agg = randomUUID();
        chains.set(agg, await writeChain(agg, 3));
      }
      const pubA = new RecordingPublisher("A");
      const pubB = new RecordingPublisher("B");
      const log: { id: string; aggregateId: string }[] = [];
      // Both publishers append to one shared log, so cross-relay order is observable.
      for (const p of [pubA, pubB]) p.published = log as RecordingPublisher["published"];

      const run = async (publisher: RecordingPublisher, relayId: string) => {
        const opts = relayOptions({ relayId, batchSize: 7 });
        for (let i = 0; i < 200; i++) {
          const r = await relayOnce(publisher, opts);
          if (r.claimed === 0 && (await db().outboxEvent.count({ where: { status: "PENDING" } })) === 0) return;
        }
      };
      await Promise.all([run(pubA, "A"), run(pubB, "B")]);

      expect(log).toHaveLength(60);
      expect(new Set(log.map((l) => l.id)).size).toBe(60);
      for (const [agg, ids] of chains) {
        expect(log.filter((l) => l.aggregateId === agg).map((l) => l.id)).toEqual(ids);
      }
      expect(await db().outboxEvent.count({ where: { status: "PUBLISHED", publishedAt: { not: null } } })).toBe(60);
      expect(await db().outboxEvent.count({ where: { claimedBy: { not: null } } })).toBe(0);
    });
  });

  describe("resilience", () => {
    it("with Redis down, checkout succeeds and the row stays PENDING without burning attempts", async () => {
      const dead = createBullPublisher("redis://127.0.0.1:1"); // nothing listens there
      try {
        const result = await checkout();
        expect(result.created).toBe(true);
        const r = await relayOnce(dead, relayOptions({ relayId: "dead" }));
        expect(r).toMatchObject({ claimed: 0, published: 0, brokerUnavailable: true });
        const row = await db().outboxEvent.findFirstOrThrow();
        expect(row).toMatchObject({ status: "PENDING", attempts: 0, claimedBy: null, publishedAt: null });
      } finally {
        await dead.close();
      }
    });

    it("if the broker drops mid-batch, claims are handed back without counting an attempt", async () => {
      await checkout();
      const flaky = new RecordingPublisher();
      flaky.failWith = new BrokerUnavailableError();
      const r = await relayOnce(flaky, relayOptions({ relayId: "flaky" }));
      expect(r).toMatchObject({ claimed: 1, brokerUnavailable: true });
      expect(await db().outboxEvent.findFirstOrThrow()).toMatchObject({ status: "PENDING", attempts: 0, claimedBy: null });
    });

    it("publish errors back off, then FAIL at max attempts; a FAILED row blocks its aggregate until requeued", async () => {
      const agg = randomUUID();
      const [first, second] = await writeChain(agg, 2);
      const broken = new RecordingPublisher();
      broken.failWith = new Error("serialization exploded");
      const opts = relayOptions({ relayId: "x", maxAttempts: 2 });

      await relayOnce(broken, opts);
      let row = await db().outboxEvent.findUniqueOrThrow({ where: { id: first } });
      expect(row).toMatchObject({ status: "PENDING", attempts: 1, lastError: "serialization exploded" });
      expect(row.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());

      await db().outboxEvent.update({ where: { id: first! }, data: { nextAttemptAt: new Date(0) } }); // skip the wait
      await relayOnce(broken, opts);
      row = await db().outboxEvent.findUniqueOrThrow({ where: { id: first } });
      expect(row).toMatchObject({ status: "FAILED", attempts: 2 });

      // Never dropped, and the next event of the same order is not published out of order.
      const ok = new RecordingPublisher();
      expect((await relayOnce(ok, opts)).claimed).toBe(0);
      expect(await db().outboxEvent.findUniqueOrThrow({ where: { id: second } })).toMatchObject({ status: "PENDING" });

      expect(await requeueFailed({ eventId: first! })).toBe(1);
      await relayOnce(ok, opts);
      await relayOnce(ok, opts);
      expect(ok.published.map((p) => p.id)).toEqual([first, second]);
    });
  });
});
