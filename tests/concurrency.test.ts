import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { priceItems } from "@/modules/catalog";
import { handleInventoryEvent } from "@/modules/inventory";
import { MockPaymentProvider, setPaymentProvider } from "@/modules/payments";
import { placeOrder } from "@/modules/orders";
import { db, disconnectDb } from "@/shared/db/prisma";
import { hasDb, resetDb, seedProduct } from "./helpers/db";
import { drain, outboxEvents } from "./helpers/pipeline";

async function checkout(sessionId: string, sku: string) {
  return placeOrder({
    sessionId,
    idempotencyKey: randomUUID(),
    correlationId: randomUUID(),
    email: "buyer@example.com",
    cart: await priceItems([{ sku, quantity: 1 }]),
  });
}

describe.skipIf(!hasDb)("concurrency: last unit of stock", () => {
  beforeEach(async () => {
    await resetDb();
    await seedProduct({ sku: "LAST-1", priceMinor: 7500, stock: 1 });
    setPaymentProvider(new MockPaymentProvider({ mode: "success", failureRate: 0, delayMs: 0 }));
  });
  afterAll(async () => {
    setPaymentProvider(null);
    await disconnectDb();
  });

  it("two simultaneous checkouts both persist, but exactly one reserves the unit", async () => {
    // Checkout never touches stock: both requests succeed immediately.
    const [a, b] = await Promise.all([checkout(randomUUID().replace(/-/g, "").padEnd(43, "a"), "LAST-1"), checkout(randomUUID().replace(/-/g, "").padEnd(43, "b"), "LAST-1")]);
    expect(a.created && b.created).toBe(true);

    // Both OrderPlaced events hit inventory at the same time.
    const placed = await outboxEvents("OrderPlaced");
    expect(placed).toHaveLength(2);
    await Promise.all(placed.map((e) => handleInventoryEvent(e)));

    expect(await outboxEvents("StockReserved")).toHaveLength(1);
    expect(await outboxEvents("StockReservationFailed")).toHaveLength(1);
    const stock = await db().stockLevel.findUniqueOrThrow({ where: { sku: "LAST-1" } });
    expect(stock.available).toBe(0);
    expect(stock.reserved).toBe(1);
    expect(await db().reservation.count()).toBe(1);
  });

  it("the saga settles with one CONFIRMED and one FAILED order, never oversold", async () => {
    await Promise.all([checkout("s".repeat(43), "LAST-1"), checkout("t".repeat(43), "LAST-1")]);
    const placed = await outboxEvents("OrderPlaced");
    await Promise.all(placed.map((e) => handleInventoryEvent(e)));
    await drain();

    const statuses = (await db().order.findMany({ select: { status: true } })).map((o) => o.status).sort();
    expect(statuses).toEqual(["CONFIRMED", "FAILED"]);
    const stock = await db().stockLevel.findUniqueOrThrow({ where: { sku: "LAST-1" } });
    expect(stock).toMatchObject({ available: 0, reserved: 0 });
  });

  it("ten concurrent reservations for 3 units: exactly 3 winners", async () => {
    await resetDb();
    await seedProduct({ sku: "THREE", priceMinor: 1000, stock: 3 });
    await Promise.all(Array.from({ length: 10 }, (_, i) => checkout(String(i).padEnd(43, "x"), "THREE")));
    const placed = await outboxEvents("OrderPlaced");
    await Promise.all(placed.map((e) => handleInventoryEvent(e)));
    expect(await outboxEvents("StockReserved")).toHaveLength(3);
    expect(await outboxEvents("StockReservationFailed")).toHaveLength(7);
    const stock = await db().stockLevel.findUniqueOrThrow({ where: { sku: "THREE" } });
    expect(stock).toMatchObject({ available: 0, reserved: 3 });
  });
});
