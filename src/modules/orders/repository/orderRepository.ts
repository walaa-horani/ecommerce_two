import { db, isUniqueViolation, type Tx } from "@/shared/db/prisma";
import { writeOutbox, type DomainEvent } from "@/shared/events";
import { assertTransition, InvalidTransitionError, type OrderStatus } from "../service/stateMachine";

async function claim(tx: Tx, eventId: string, consumer: string): Promise<boolean> {
  const r = await tx.ordersProcessedEvent.createMany({ data: [{ eventId, consumer }], skipDuplicates: true });
  return r.count === 1;
}

export type NewOrder = {
  id: string;
  trackingToken: string;
  sessionId: string;
  idempotencyKey: string;
  requestHash: string;
  correlationId: string;
  currency: string;
  subtotalMinor: number;
  totalMinor: number;
  lines: { sku: string; name: string; quantity: number; unitPriceMinor: number; lineTotalMinor: number }[];
};

export async function findByIdempotencyKey(sessionId: string, idempotencyKey: string) {
  return db().order.findUnique({
    where: { sessionId_idempotencyKey: { sessionId, idempotencyKey } },
    select: { trackingToken: true, requestHash: true, status: true },
  });
}

/**
 * Persist the order, its lines, its first history row AND the OrderPlaced
 * outbox event in ONE transaction. Returns "conflict" when a concurrent
 * request with the same idempotency key won the race.
 */
export async function insertOrderWithEvent(order: NewOrder, event: DomainEvent): Promise<"created" | "conflict"> {
  try {
    await db().$transaction(async (tx) => {
      await tx.order.create({
        data: {
          id: order.id,
          trackingToken: order.trackingToken,
          sessionId: order.sessionId,
          idempotencyKey: order.idempotencyKey,
          requestHash: order.requestHash,
          correlationId: order.correlationId,
          currency: order.currency,
          subtotalMinor: order.subtotalMinor,
          totalMinor: order.totalMinor,
          lines: { create: order.lines },
          history: { create: { fromStatus: null, toStatus: "PENDING", eventId: null } },
        },
      });
      await writeOutbox(tx, [event]);
    });
    return "created";
  } catch (error) {
    if (isUniqueViolation(error)) return "conflict";
    throw error;
  }
}

export type OrderSnapshot = { id: string; status: OrderStatus; totalMinor: number; currency: string };

/**
 * Apply one event-driven transition: inbox claim, guarded status update
 * (`WHERE status = from`), history row and follow-up events, all in one tx.
 */
export async function applyTransition(args: {
  eventId: string;
  consumer: string;
  orderId: string;
  to: OrderStatus;
  reason?: string;
  buildEvents: (order: OrderSnapshot) => DomainEvent[];
}): Promise<"applied" | "duplicate"> {
  return db().$transaction(async (tx) => {
    if (!(await claim(tx, args.eventId, args.consumer))) return "duplicate";
    const order = await tx.order.findUnique({
      where: { id: args.orderId },
      select: { id: true, status: true, totalMinor: true, currency: true },
    });
    if (!order) throw new Error(`order ${args.orderId} not found`);
    assertTransition(order.status, args.to);
    const updated = await tx.order.updateMany({
      where: { id: order.id, status: order.status },
      data: { status: args.to, ...(args.reason ? { statusReason: args.reason } : {}) },
    });
    if (updated.count !== 1) throw new InvalidTransitionError(order.status, args.to);
    await tx.orderStatusChange.create({
      data: { orderId: order.id, fromStatus: order.status, toStatus: args.to, eventId: args.eventId },
    });
    await writeOutbox(tx, args.buildEvents(order));
    return "applied";
  });
}

const ownerView = {
  trackingToken: true,
  status: true,
  statusReason: true,
  currency: true,
  subtotalMinor: true,
  totalMinor: true,
  createdAt: true,
  updatedAt: true,
  lines: { select: { sku: true, name: true, quantity: true, unitPriceMinor: true, lineTotalMinor: true } },
  history: { select: { toStatus: true, createdAt: true }, orderBy: { createdAt: "asc" as const } },
} as const;

/** Owner-scoped lookup: both the token AND the session must match. */
export async function findForOwner(trackingToken: string, sessionId: string) {
  return db().order.findFirst({ where: { trackingToken, sessionId }, select: ownerView });
}

export async function findAllForSession(sessionId: string, take = 20) {
  return db().order.findMany({
    where: { sessionId },
    orderBy: { createdAt: "desc" },
    take,
    select: { trackingToken: true, status: true, totalMinor: true, currency: true, createdAt: true, lines: { select: { name: true, quantity: true } } },
  });
}
