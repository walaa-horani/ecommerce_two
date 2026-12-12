import { db } from "@/shared/db/prisma";

/**
 * Put FAILED outbox rows back to PENDING with a fresh attempt budget. A FAILED
 * row blocks later events of the same aggregate (strict per-order ordering),
 * so this is how an operator unblocks it after fixing the cause.
 */
export async function requeueFailed(target: { eventId: string } | { all: true }): Promise<number> {
  const res = await db().outboxEvent.updateMany({
    where: { status: "FAILED", ...("eventId" in target ? { id: target.eventId } : {}) },
    data: { status: "PENDING", attempts: 0, nextAttemptAt: new Date(), claimedBy: null, claimedUntil: null },
  });
  return res.count;
}
