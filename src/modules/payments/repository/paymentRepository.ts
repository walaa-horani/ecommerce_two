import { db, type Tx } from "@/shared/db/prisma";
import { writeOutbox, type DomainEvent } from "@/shared/events";

async function claim(tx: Tx, eventId: string, consumer: string): Promise<boolean> {
  const r = await tx.paymentsProcessedEvent.createMany({ data: [{ eventId, consumer }], skipDuplicates: true });
  return r.count === 1;
}

export type PaymentRow = { id: string; status: "PENDING" | "PROCESSING" | "CAPTURED" | "FAILED"; amountMinor: number; currency: string };

/**
 * Create the payment for an order (one per order, unique orderId) and move
 * it PENDING -> PROCESSING with a guarded update. Safe to call repeatedly.
 */
export async function beginPayment(args: { orderId: string; amountMinor: number; currency: string; provider: string }): Promise<PaymentRow> {
  return db().$transaction(async (tx) => {
    await tx.payment.createMany({
      data: [{ orderId: args.orderId, amountMinor: args.amountMinor, currency: args.currency, provider: args.provider }],
      skipDuplicates: true,
    });
    await tx.payment.updateMany({ where: { orderId: args.orderId, status: "PENDING" }, data: { status: "PROCESSING" } });
    return tx.payment.findUniqueOrThrow({
      where: { orderId: args.orderId },
      select: { id: true, status: true, amountMinor: true, currency: true },
    });
  });
}

/**
 * Record the provider outcome: inbox claim, guarded PROCESSING -> final
 * status, and the outcome event, in one transaction.
 */
export async function finalizePayment(args: {
  eventId: string;
  consumer: string;
  orderId: string;
  status: "CAPTURED" | "FAILED";
  providerReference?: string;
  failureReason?: string;
  event: DomainEvent;
}): Promise<"finalized" | "duplicate" | "already_final"> {
  return db().$transaction(async (tx) => {
    if (!(await claim(tx, args.eventId, args.consumer))) return "duplicate";
    const updated = await tx.payment.updateMany({
      where: { orderId: args.orderId, status: "PROCESSING" },
      data: {
        status: args.status,
        providerReference: args.providerReference ?? null,
        failureReason: args.failureReason ?? null,
      },
    });
    if (updated.count !== 1) return "already_final";
    await writeOutbox(tx, [args.event]);
    return "finalized";
  });
}

export async function findByOrderId(orderId: string) {
  return db().payment.findUnique({ where: { orderId }, select: { status: true, amountMinor: true } });
}
