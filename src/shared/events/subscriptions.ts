import type { EventType } from "./contracts";

/**
 * Who consumes what. Data only: no module code is imported here.
 * Each consumer gets its own BullMQ queue so one slow consumer never blocks another.
 */
export const subscriptions = {
  inventory: ["OrderPlaced", "OrderPaid", "OrderCancelled"],
  orders: ["StockReserved", "StockReservationFailed", "PaymentCaptured", "PaymentFailed", "StockCommitted"],
  payments: ["PaymentRequested"],
  notifications: ["OrderPlaced", "OrderConfirmed", "OrderCancelled", "OrderFailed"],
} as const satisfies Record<string, readonly EventType[]>;

export type ConsumerName = keyof typeof subscriptions;
export const consumerNames = Object.keys(subscriptions) as ConsumerName[];

export function consumersFor(type: string): ConsumerName[] {
  return consumerNames.filter((c) => (subscriptions[c] as readonly string[]).includes(type));
}

export const queueNameFor = (consumer: ConsumerName) => `consumer.${consumer}`;
export const DEAD_LETTER_QUEUE = "dead-letter";

/** Bounded retries with exponential backoff: 1s, 2s, 4s, 8s, then DLQ. */
export const JOB_ATTEMPTS = 5;
export const JOB_BACKOFF = { type: "exponential", delay: 1_000 } as const;
