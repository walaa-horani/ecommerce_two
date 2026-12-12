import type { AnyEvent } from "@/shared/events";
import { logger } from "@/shared/logger";
import * as repo from "../repository/notificationRepository";
import { getSender } from "../service/sender";

export const CONSUMER = "notifications";

const kindFor = {
  OrderConfirmed: "ORDER_CONFIRMED",
  OrderCancelled: "ORDER_CANCELLED",
  OrderFailed: "ORDER_FAILED",
} as const;

/**
 * At most one notification per (order, kind). A crash after sending but
 * before commit can resend once (at-least-once channel), never more.
 */
export async function handleNotificationEvent(event: AnyEvent): Promise<void> {
  if (event.type === "OrderPlaced") {
    await repo.saveContact({ eventId: event.id, consumer: CONSUMER, orderId: event.payload.orderId, email: event.payload.contactEmail });
    return;
  }
  if (event.type !== "OrderConfirmed" && event.type !== "OrderCancelled" && event.type !== "OrderFailed") {
    logger.warn("notifications.unexpected_event", { type: event.type });
    return;
  }
  const { orderId } = event.payload;
  const kind = kindFor[event.type];
  const email = await repo.findContactEmail(orderId);
  // Contact arrives via OrderPlaced on the same queue; if it is not there yet, retry.
  if (!email) throw new Error("contact not stored yet");
  const sender = getSender();
  const result = await repo.deliverOnce({
    eventId: event.id,
    consumer: CONSUMER,
    orderId,
    kind,
    channel: sender.channel,
    send: () => sender.send({ to: email, kind, orderId }),
  });
  if (result === "duplicate") logger.info("notifications.duplicate_skipped", { kind });
}
