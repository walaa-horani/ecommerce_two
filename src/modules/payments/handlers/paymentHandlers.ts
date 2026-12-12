import { followUp, PermanentEventError, type AnyEvent } from "@/shared/events";
import { logger } from "@/shared/logger";
import * as repo from "../repository/paymentRepository";
import { getPaymentProvider } from "../service/providerRegistry";

export const CONSUMER = "payments";

/**
 * Charge once per order. Order of operations makes double charges impossible:
 * 1) guarded PENDING->PROCESSING, 2) provider call keyed by orderId (the
 * provider dedupes), 3) inbox claim + final status + outcome event in one tx.
 * A crash between 2 and 3 retries safely: the provider returns the same result.
 */
export async function handlePaymentEvent(event: AnyEvent): Promise<void> {
  if (event.type !== "PaymentRequested") {
    logger.warn("payments.unexpected_event", { type: event.type });
    return;
  }
  const { orderId, amountMinor, currency } = event.payload;
  const provider = getPaymentProvider();
  const payment = await repo.beginPayment({ orderId, amountMinor, currency, provider: provider.name });

  if (payment.status === "CAPTURED" || payment.status === "FAILED") {
    logger.info("payments.already_final", { status: payment.status });
    return;
  }
  if (payment.amountMinor !== amountMinor || payment.currency !== currency) {
    throw new PermanentEventError("payment amount mismatch for order");
  }

  const result = await provider.charge({ idempotencyKey: `order_${orderId}`, amountMinor, currency });

  const outcome = result.ok
    ? await repo.finalizePayment({
        eventId: event.id,
        consumer: CONSUMER,
        orderId,
        status: "CAPTURED",
        providerReference: result.reference,
        event: followUp(event, "PaymentCaptured", { orderId, paymentId: payment.id, amountMinor, providerReference: result.reference }),
      })
    : await repo.finalizePayment({
        eventId: event.id,
        consumer: CONSUMER,
        orderId,
        status: "FAILED",
        failureReason: result.reason,
        event: followUp(event, "PaymentFailed", { orderId, paymentId: payment.id, reason: result.reason }),
      });
  logger.info("payments.charge", { ok: result.ok, outcome, amountMinor });
}
