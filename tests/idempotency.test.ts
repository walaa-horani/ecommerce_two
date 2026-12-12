import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { priceItems } from "@/modules/catalog";
import { handleInventoryEvent } from "@/modules/inventory";
import { handleNotificationEvent, LogEmailSender, setSender } from "@/modules/notifications";
import { IdempotencyConflictError, placeOrder } from "@/modules/orders";
import { handlePaymentEvent, MockPaymentProvider, setPaymentProvider } from "@/modules/payments";
import { db, disconnectDb } from "@/shared/db/prisma";
import { hasDb, resetDb, seedProduct } from "./helpers/db";
import { drain, outboxEvents } from "./helpers/pipeline";

const SESSION = "S".repeat(43);

async function order(idempotencyKey = randomUUID(), quantity = 2, email = "buyer@example.com") {
  return placeOrder({
    sessionId: SESSION,
    idempotencyKey,
    correlationId: randomUUID(),
    email,
    cart: await priceItems([{ sku: "SKU-A", quantity }]),
  });
}

describe.skipIf(!hasDb)("idempotency", () => {
  let provider: MockPaymentProvider;
  let sender: LogEmailSender;

  beforeEach(async () => {
    await resetDb();
    await seedProduct({ sku: "SKU-A", priceMinor: 7500, stock: 10 });
    provider = new MockPaymentProvider({ mode: "success", failureRate: 0, delayMs: 0 });
    sender = new LogEmailSender();
    setPaymentProvider(provider);
    setSender(sender);
  });
  afterAll(async () => {
    setPaymentProvider(null);
    await disconnectDb();
  });

  describe("checkout", () => {
    it("same idempotency key (retry / double click) creates one order and one event", async () => {
      const key = randomUUID();
      const results = await Promise.all([order(key), order(key), order(key)]);
      const again = await order(key);
      const tokens = new Set([...results, again].map((r) => r.trackingToken));
      expect(tokens.size).toBe(1);
      expect(await db().order.count()).toBe(1);
      expect(await outboxEvents("OrderPlaced")).toHaveLength(1);
      expect(results.filter((r) => r.created)).toHaveLength(1);
    });

    it("reusing a key with a different cart is rejected", async () => {
      const key = randomUUID();
      await order(key, 1);
      await expect(order(key, 3)).rejects.toBeInstanceOf(IdempotencyConflictError);
      expect(await db().order.count()).toBe(1);
    });

    it("prices come from the database, not the client", async () => {
      await order(randomUUID(), 2);
      const o = await db().order.findFirstOrThrow({ include: { lines: true } });
      expect(o.totalMinor).toBe(15000);
      expect(o.lines[0]?.unitPriceMinor).toBe(7500);
    });
  });

  describe("consumers", () => {
    it("a duplicated OrderPlaced reserves stock once (sequential and concurrent)", async () => {
      await order();
      const [placed] = await outboxEvents("OrderPlaced");
      await handleInventoryEvent(placed!);
      await Promise.all([handleInventoryEvent(placed!), handleInventoryEvent(placed!)]);
      const stock = await db().stockLevel.findUniqueOrThrow({ where: { sku: "SKU-A" } });
      expect(stock).toMatchObject({ available: 8, reserved: 2 });
      expect(await db().reservation.count()).toBe(1);
      expect(await outboxEvents("StockReserved")).toHaveLength(1);
    });

    it("a duplicated PaymentRequested charges once", async () => {
      await order();
      await drain();
      const [requested] = await outboxEvents("PaymentRequested");
      await Promise.all([handlePaymentEvent(requested!), handlePaymentEvent(requested!)]);
      await handlePaymentEvent(requested!);
      expect(provider.executedCharges).toBe(1);
      expect(await db().payment.count()).toBe(1);
      expect(await outboxEvents("PaymentCaptured")).toHaveLength(1);
    });

    it("a duplicated OrderConfirmed notifies once", async () => {
      await order();
      await drain();
      const [confirmed] = await outboxEvents("OrderConfirmed");
      expect(sender.sent).toBe(1);
      await Promise.all([handleNotificationEvent(confirmed!), handleNotificationEvent(confirmed!)]);
      await handleNotificationEvent(confirmed!);
      expect(sender.sent).toBe(1);
    });

    it("payment failure compensates: order CANCELLED and stock released", async () => {
      setPaymentProvider(new MockPaymentProvider({ mode: "fail", failureRate: 1, delayMs: 0 }));
      await order(randomUUID(), 3);
      await drain();
      const o = await db().order.findFirstOrThrow();
      expect(o.status).toBe("CANCELLED");
      const stock = await db().stockLevel.findUniqueOrThrow({ where: { sku: "SKU-A" } });
      expect(stock).toMatchObject({ available: 10, reserved: 0 });
      expect(await outboxEvents("StockReleased")).toHaveLength(1);
      // Replaying the compensation does not release twice.
      const [cancelled] = await outboxEvents("OrderCancelled");
      await handleInventoryEvent(cancelled!);
      expect(await db().stockLevel.findUniqueOrThrow({ where: { sku: "SKU-A" } })).toMatchObject({ available: 10, reserved: 0 });
    });

    it("every event in the chain carries the checkout correlationId", async () => {
      const correlationId = randomUUID();
      await placeOrder({
        sessionId: SESSION,
        idempotencyKey: randomUUID(),
        correlationId,
        email: "buyer@example.com",
        cart: await priceItems([{ sku: "SKU-A", quantity: 1 }]),
      });
      await drain();
      const events = await outboxEvents();
      expect(events.map((e) => e.type)).toEqual([
        "OrderPlaced", "StockReserved", "PaymentRequested", "PaymentCaptured", "OrderPaid", "StockCommitted", "OrderConfirmed",
      ]);
      expect(new Set(events.map((e) => e.correlationId))).toEqual(new Set([correlationId]));
    });
  });
});
