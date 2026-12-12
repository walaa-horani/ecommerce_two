import { followUp, PermanentEventError, type AnyEvent } from "@/shared/events";
import { logger } from "@/shared/logger";
import * as repo from "../repository/orderRepository";
import { InvalidTransitionError } from "../service/stateMachine";

export const CONSUMER = "orders";

/** Saga coordinator: each incoming fact moves the order one explicit step. */
export async function handleOrderEvent(event: AnyEvent): Promise<void> {
  const base = { eventId: event.id, consumer: CONSUMER };
  try {
    switch (event.type) {
      case "StockReserved": {
        const { orderId } = event.payload;
        await repo.applyTransition({
          ...base,
          orderId,
          to: "STOCK_RESERVED",
          buildEvents: (o) => [followUp(event, "PaymentRequested", { orderId, amountMinor: o.totalMinor, currency: o.currency })],
        });
        return;
      }
      case "StockReservationFailed": {
        const { orderId, reason } = event.payload;
        await repo.applyTransition({
          ...base,
          orderId,
          to: "FAILED",
          reason,
          buildEvents: () => [followUp(event, "OrderFailed", { orderId, reason })],
        });
        return;
      }
      case "PaymentCaptured": {
        const { orderId } = event.payload;
        await repo.applyTransition({ ...base, orderId, to: "PAID", buildEvents: () => [followUp(event, "OrderPaid", { orderId })] });
        return;
      }
      case "PaymentFailed": {
        // Compensation: cancel the order; inventory reacts to OrderCancelled by releasing stock.
        const { orderId, reason } = event.payload;
        await repo.applyTransition({
          ...base,
          orderId,
          to: "CANCELLED",
          reason: `payment_failed: ${reason}`,
          buildEvents: () => [followUp(event, "OrderCancelled", { orderId, reason: "payment_failed" })],
        });
        return;
      }
      case "StockCommitted": {
        const { orderId } = event.payload;
        await repo.applyTransition({ ...base, orderId, to: "CONFIRMED", buildEvents: () => [followUp(event, "OrderConfirmed", { orderId })] });
        return;
      }
      default:
        logger.warn("orders.unexpected_event", { type: event.type });
    }
  } catch (error) {
    if (error instanceof InvalidTransitionError) {
      // Rejected, not retried: it is surfaced in the DLQ and /admin/events.
      throw new PermanentEventError(error.message);
    }
    throw error;
  }
}
