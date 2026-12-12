/**
 * Test-only event pipeline: publishes outbox rows straight to the module
 * handlers (what relay + BullMQ do in production), with the same envelope
 * validation, so saga flows can be tested without Redis.
 */
import { handleInventoryEvent } from "@/modules/inventory";
import { handleNotificationEvent } from "@/modules/notifications";
import { handleOrderEvent } from "@/modules/orders";
import { handlePaymentEvent } from "@/modules/payments";
import { db } from "@/shared/db/prisma";
import { parseEvent, type AnyEvent } from "@/shared/events/contracts";
import { consumersFor, type ConsumerName } from "@/shared/events/subscriptions";

export const handlers: Record<ConsumerName, (e: AnyEvent) => Promise<void>> = {
  inventory: handleInventoryEvent,
  orders: handleOrderEvent,
  payments: handlePaymentEvent,
  notifications: handleNotificationEvent,
};

export async function outboxEvents(type?: string): Promise<AnyEvent[]> {
  const rows = await db().outboxEvent.findMany({ where: type ? { type } : undefined, orderBy: { seq: "asc" } });
  return rows.map((r) =>
    parseEvent({
      id: r.id,
      type: r.type,
      version: r.version,
      occurredAt: r.occurredAt.toISOString(),
      correlationId: r.correlationId,
      causationId: r.causationId,
      aggregateId: r.aggregateId,
      payload: r.payload,
    }),
  );
}

/** Deliver every unpublished event to its consumers until the outbox is empty. */
export async function drain(maxRounds = 20): Promise<void> {
  for (let round = 0; round < maxRounds; round++) {
    const rows = await db().outboxEvent.findMany({ where: { status: "PENDING" }, orderBy: { seq: "asc" } });
    if (rows.length === 0) return;
    await db().outboxEvent.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { status: "PUBLISHED", publishedAt: new Date() } });
    const events = await outboxEvents();
    const fresh = events.filter((e) => rows.some((r) => r.id === e.id));
    for (const e of fresh) {
      for (const c of consumersFor(e.type)) await handlers[c](e);
    }
  }
  throw new Error("pipeline did not settle");
}
