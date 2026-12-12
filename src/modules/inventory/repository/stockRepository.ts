import { db, type Tx } from "@/shared/db/prisma";
import { writeOutbox, type DomainEvent } from "@/shared/events";

/** Inbox: returns false if this consumer already processed the event. */
async function claim(tx: Tx, eventId: string, consumer: string): Promise<boolean> {
  const r = await tx.inventoryProcessedEvent.createMany({ data: [{ eventId, consumer }], skipDuplicates: true });
  return r.count === 1;
}

class InsufficientStock extends Error {
  constructor(public readonly sku: string) {
    super(`insufficient stock for ${sku}`);
  }
}

export type ReserveResult = { kind: "reserved" } | { kind: "duplicate" } | { kind: "insufficient"; sku: string };

/**
 * Reserve every line atomically. Each decrement is a guarded UPDATE
 * (`available >= qty`), never read-then-write, so concurrent orders cannot
 * oversell. Any short line rolls back the whole transaction (inbox included).
 */
export async function reserveLines(args: {
  eventId: string;
  consumer: string;
  orderId: string;
  lines: { sku: string; quantity: number }[];
  onSuccess: DomainEvent;
}): Promise<ReserveResult> {
  try {
    return await db().$transaction(async (tx) => {
      if (!(await claim(tx, args.eventId, args.consumer))) return { kind: "duplicate" } as const;
      for (const line of args.lines) {
        const updated = await tx.stockLevel.updateMany({
          where: { sku: line.sku, available: { gte: line.quantity } },
          data: { available: { decrement: line.quantity }, reserved: { increment: line.quantity } },
        });
        if (updated.count !== 1) throw new InsufficientStock(line.sku);
      }
      await tx.reservation.createMany({
        data: args.lines.map((l) => ({ orderId: args.orderId, sku: l.sku, quantity: l.quantity })),
      });
      await writeOutbox(tx, [args.onSuccess]);
      return { kind: "reserved" } as const;
    });
  } catch (error) {
    if (error instanceof InsufficientStock) return { kind: "insufficient", sku: error.sku };
    throw error;
  }
}

/** Record a failed reservation (separate tx, after the rollback). */
export async function recordReservationFailure(args: { eventId: string; consumer: string; onFailure: DomainEvent }): Promise<"recorded" | "duplicate"> {
  return db().$transaction(async (tx) => {
    if (!(await claim(tx, args.eventId, args.consumer))) return "duplicate";
    await writeOutbox(tx, [args.onFailure]);
    return "recorded";
  });
}

/**
 * Move every RESERVED reservation of an order to COMMITTED or RELEASED.
 * Each row flips with a status guard, so a replay changes nothing.
 */
export async function settleReservations(args: {
  eventId: string;
  consumer: string;
  orderId: string;
  to: "COMMITTED" | "RELEASED";
  buildEvent: (lines: { sku: string; quantity: number }[]) => DomainEvent | null;
}): Promise<"settled" | "duplicate"> {
  return db().$transaction(async (tx) => {
    if (!(await claim(tx, args.eventId, args.consumer))) return "duplicate";
    const reservations = await tx.reservation.findMany({ where: { orderId: args.orderId, status: "RESERVED" } });
    const settled: { sku: string; quantity: number }[] = [];
    for (const r of reservations) {
      const flipped = await tx.reservation.updateMany({ where: { id: r.id, status: "RESERVED" }, data: { status: args.to } });
      if (flipped.count !== 1) continue;
      await tx.stockLevel.update({
        where: { sku: r.sku },
        data:
          args.to === "RELEASED"
            ? { reserved: { decrement: r.quantity }, available: { increment: r.quantity } }
            : { reserved: { decrement: r.quantity } },
      });
      settled.push({ sku: r.sku, quantity: r.quantity });
    }
    const event = args.buildEvent(settled);
    if (event) await writeOutbox(tx, [event]);
    return "settled";
  });
}

export async function getStock(sku: string): Promise<{ available: number; reserved: number } | null> {
  return db().stockLevel.findUnique({ where: { sku }, select: { available: true, reserved: true } });
}

export async function getStockForSkus(skus: string[]): Promise<Map<string, number>> {
  const rows = await db().stockLevel.findMany({ where: { sku: { in: skus } }, select: { sku: true, available: true } });
  return new Map(rows.map((r) => [r.sku, r.available]));
}
