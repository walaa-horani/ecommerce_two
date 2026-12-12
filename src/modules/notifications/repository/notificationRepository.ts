import { db, type Tx } from "@/shared/db/prisma";

async function claim(tx: Tx, eventId: string, consumer: string): Promise<boolean> {
  const r = await tx.notificationsProcessedEvent.createMany({ data: [{ eventId, consumer }], skipDuplicates: true });
  return r.count === 1;
}

export type Kind = "ORDER_CONFIRMED" | "ORDER_CANCELLED" | "ORDER_FAILED";

/** Store the contact this module needs; notifications owns its own copy. */
export async function saveContact(args: { eventId: string; consumer: string; orderId: string; email: string }): Promise<void> {
  await db().$transaction(async (tx) => {
    if (!(await claim(tx, args.eventId, args.consumer))) return;
    await tx.contact.createMany({ data: [{ orderId: args.orderId, email: args.email }], skipDuplicates: true });
  });
}

export async function findContactEmail(orderId: string): Promise<string | null> {
  const c = await db().contact.findUnique({ where: { orderId }, select: { email: true } });
  return c?.email ?? null;
}

/**
 * Send at most once per (order, kind). The row is locked FOR UPDATE, so two
 * concurrent duplicate deliveries serialise: the second sees sentAt set and
 * skips. The inbox claim commits together with sentAt.
 */
export async function deliverOnce(args: {
  eventId: string;
  consumer: string;
  orderId: string;
  kind: Kind;
  channel: string;
  send: () => Promise<void>;
}): Promise<"sent" | "duplicate"> {
  await db().notification.createMany({
    data: [{ orderId: args.orderId, kind: args.kind, channel: args.channel }],
    skipDuplicates: true,
  });
  return db().$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<{ sentAt: Date | null }[]>`
        SELECT "sentAt" FROM "notifications"."Notification"
        WHERE "orderId" = ${args.orderId} AND "kind" = ${args.kind}::"notifications"."NotificationKind"
        FOR UPDATE`;
      await claim(tx, args.eventId, args.consumer);
      if (rows[0]?.sentAt) return "duplicate" as const;
      await args.send();
      await tx.notification.updateMany({
        where: { orderId: args.orderId, kind: args.kind, sentAt: null },
        data: { sentAt: new Date() },
      });
      return "sent" as const;
    },
    { timeout: 15_000 },
  );
}

export async function countFor(orderId: string): Promise<number> {
  return db().notification.count({ where: { orderId, sentAt: { not: null } } });
}
