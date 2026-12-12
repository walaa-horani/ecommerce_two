import { followUp, type AnyEvent } from "@/shared/events";
import { logger } from "@/shared/logger";
import * as repo from "../repository/stockRepository";

export const CONSUMER = "inventory";

/** Idempotent consumer for the inventory module (dedupe by event id). */
export async function handleInventoryEvent(event: AnyEvent): Promise<void> {
  switch (event.type) {
    case "OrderPlaced": {
      const { orderId, lines } = event.payload;
      const result = await repo.reserveLines({
        eventId: event.id,
        consumer: CONSUMER,
        orderId,
        lines,
        onSuccess: followUp(event, "StockReserved", { orderId, lines }),
      });
      if (result.kind === "insufficient") {
        await repo.recordReservationFailure({
          eventId: event.id,
          consumer: CONSUMER,
          onFailure: followUp(event, "StockReservationFailed", { orderId, reason: "out_of_stock", sku: result.sku }),
        });
        logger.info("inventory.reservation_failed", { sku: result.sku });
      } else {
        logger.info("inventory.reserve", { result: result.kind });
      }
      return;
    }
    case "OrderPaid": {
      const { orderId } = event.payload;
      await repo.settleReservations({
        eventId: event.id,
        consumer: CONSUMER,
        orderId,
        to: "COMMITTED",
        buildEvent: () => followUp(event, "StockCommitted", { orderId }),
      });
      return;
    }
    case "OrderCancelled": {
      // Compensation: give reserved units back to available stock.
      const { orderId } = event.payload;
      await repo.settleReservations({
        eventId: event.id,
        consumer: CONSUMER,
        orderId,
        to: "RELEASED",
        buildEvent: (lines) => (lines.length > 0 ? followUp(event, "StockReleased", { orderId, lines }) : null),
      });
      return;
    }
    default:
      logger.warn("inventory.unexpected_event", { type: event.type });
  }
}
