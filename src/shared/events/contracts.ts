import { randomUUID } from "node:crypto";
import { z } from "zod";

/**
 * Event contracts shared by all modules. Types are past-tense facts.
 * A breaking payload change must add a NEW version entry, never edit one.
 */
const id = z.string().min(1).max(64);
const sku = z.string().min(1).max(64);
const currency = z.string().length(3);
const minor = z.number().int().nonnegative().max(1_000_000_000);
const stockLines = z
  .array(z.object({ sku, quantity: z.number().int().positive().max(100) }))
  .min(1)
  .max(50);
const reason = z.string().min(1).max(200);

export const eventCatalog = {
  OrderPlaced: {
    version: 1,
    // contactEmail is PII: only notifications reads it; it is never shown in admin or logs.
    schema: z.object({ orderId: id, lines: stockLines, currency, totalMinor: minor, contactEmail: z.email().max(254) }),
  },
  StockReserved: { version: 1, schema: z.object({ orderId: id, lines: stockLines }) },
  StockReservationFailed: { version: 1, schema: z.object({ orderId: id, reason, sku: sku.optional() }) },
  PaymentRequested: { version: 1, schema: z.object({ orderId: id, amountMinor: minor.positive(), currency }) },
  PaymentCaptured: {
    version: 1,
    schema: z.object({ orderId: id, paymentId: id, amountMinor: minor, providerReference: z.string().max(100) }),
  },
  PaymentFailed: { version: 1, schema: z.object({ orderId: id, paymentId: id, reason }) },
  OrderPaid: { version: 1, schema: z.object({ orderId: id }) },
  StockCommitted: { version: 1, schema: z.object({ orderId: id }) },
  OrderConfirmed: { version: 1, schema: z.object({ orderId: id }) },
  OrderCancelled: { version: 1, schema: z.object({ orderId: id, reason }) },
  OrderFailed: { version: 1, schema: z.object({ orderId: id, reason }) },
  StockReleased: { version: 1, schema: z.object({ orderId: id, lines: stockLines }) },
} as const;

export type EventType = keyof typeof eventCatalog;
export const eventTypes = Object.keys(eventCatalog) as [EventType, ...EventType[]];
export type EventPayload<T extends EventType> = z.infer<(typeof eventCatalog)[T]["schema"]>;

export type DomainEvent<T extends EventType = EventType> = {
  id: string;
  type: T;
  version: number;
  occurredAt: string;
  correlationId: string;
  causationId: string | null;
  aggregateId: string;
  payload: EventPayload<T>;
};

/** Discriminated union of every event, for exhaustive `switch (event.type)`. */
export type AnyEvent = { [K in EventType]: DomainEvent<K> }[EventType];

const envelopeSchema = z.object({
  id: z.uuid(),
  type: z.enum(eventTypes),
  version: z.number().int().positive(),
  occurredAt: z.iso.datetime(),
  correlationId: z.string().min(8).max(64),
  causationId: z.string().max(64).nullable(),
  aggregateId: id,
  payload: z.unknown(),
});

export class InvalidEventError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidEventError";
  }
}

/** Validate an incoming envelope AND its payload against the declared version. */
export function parseEvent(raw: unknown): AnyEvent {
  const env = envelopeSchema.safeParse(raw);
  if (!env.success) throw new InvalidEventError("invalid event envelope");
  const entry = eventCatalog[env.data.type];
  if (entry.version !== env.data.version) {
    throw new InvalidEventError(`unsupported version ${env.data.version} for ${env.data.type}`);
  }
  const payload = entry.schema.safeParse(env.data.payload);
  if (!payload.success) throw new InvalidEventError(`invalid payload for ${env.data.type}`);
  return { ...env.data, payload: payload.data } as AnyEvent;
}

export type EventMeta = { correlationId: string; causationId?: string | null; aggregateId: string };

/** Build a new event; the payload is validated so producers cannot emit bad data. */
export function createEvent<T extends EventType>(type: T, payload: EventPayload<T>, meta: EventMeta): DomainEvent<T> {
  const parsed = eventCatalog[type].schema.parse(payload) as EventPayload<T>;
  return {
    id: randomUUID(),
    type,
    version: eventCatalog[type].version,
    occurredAt: new Date().toISOString(),
    correlationId: meta.correlationId,
    causationId: meta.causationId ?? null,
    aggregateId: meta.aggregateId,
    payload: parsed,
  };
}

/** Derive a follow-up event that keeps the correlation chain intact. */
export function followUp<T extends EventType>(cause: DomainEvent, type: T, payload: EventPayload<T>): DomainEvent<T> {
  return createEvent(type, payload, {
    correlationId: cause.correlationId,
    causationId: cause.id,
    aggregateId: cause.aggregateId,
  });
}

/** Thrown by handlers for failures that retrying cannot fix: goes straight to the DLQ. */
export class PermanentEventError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentEventError";
  }
}
