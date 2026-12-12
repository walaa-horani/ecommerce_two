import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { createEvent } from "@/shared/events";
import { logger } from "@/shared/logger";
import * as repo from "../repository/orderRepository";
import type { OrderStatus } from "./stateMachine";

/** Boundary schema for POST /api/checkout. Prices are NOT accepted from the client. */
export const checkoutRequestSchema = z.object({
  items: z
    .array(z.object({ sku: z.string().min(1).max(64), quantity: z.number().int().min(1).max(10) }))
    .min(1)
    .max(20),
  email: z.email().max(254),
  idempotencyKey: z.uuid(),
});
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;

export type PricedCartInput = {
  currency: string;
  subtotalMinor: number;
  lines: { sku: string; name: string; quantity: number; unitPriceMinor: number; lineTotalMinor: number }[];
};

export class IdempotencyConflictError extends Error {
  constructor() {
    super("idempotency key reused with a different request");
    this.name = "IdempotencyConflictError";
  }
}

const TRACKING_TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const isTrackingToken = (t: string) => TRACKING_TOKEN.test(t);

function requestHash(cart: PricedCartInput, email: string): string {
  const canonical = JSON.stringify({
    email: email.toLowerCase(),
    lines: cart.lines.map((l) => [l.sku, l.quantity]).sort(),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

/**
 * Non-blocking checkout: persist the order + OrderPlaced outbox event in one
 * transaction and return. Stock, payment and notification happen later,
 * driven by events. Same (session, idempotencyKey) returns the same order.
 */
export async function placeOrder(input: {
  sessionId: string;
  idempotencyKey: string;
  correlationId: string;
  email: string;
  cart: PricedCartInput;
}): Promise<{ trackingToken: string; status: OrderStatus; created: boolean }> {
  const hash = requestHash(input.cart, input.email);

  const replay = async () => {
    const existing = await repo.findByIdempotencyKey(input.sessionId, input.idempotencyKey);
    if (!existing) return null;
    if (existing.requestHash !== hash) throw new IdempotencyConflictError();
    logger.info("checkout.idempotent_replay");
    return { trackingToken: existing.trackingToken, status: existing.status, created: false };
  };

  const previous = await replay();
  if (previous) return previous;

  const orderId = randomUUID();
  const trackingToken = randomBytes(32).toString("base64url");
  const totalMinor = input.cart.subtotalMinor; // no shipping/tax/discounts yet
  const event = createEvent(
    "OrderPlaced",
    {
      orderId,
      lines: input.cart.lines.map((l) => ({ sku: l.sku, quantity: l.quantity })),
      currency: input.cart.currency,
      totalMinor,
      contactEmail: input.email,
    },
    { correlationId: input.correlationId, aggregateId: orderId },
  );

  const result = await repo.insertOrderWithEvent(
    {
      id: orderId,
      trackingToken,
      sessionId: input.sessionId,
      idempotencyKey: input.idempotencyKey,
      requestHash: hash,
      correlationId: input.correlationId,
      currency: input.cart.currency,
      subtotalMinor: input.cart.subtotalMinor,
      totalMinor,
      lines: input.cart.lines,
    },
    event,
  );

  if (result === "conflict") {
    const winner = await replay();
    if (winner) return winner;
    throw new Error("order insert conflicted but no order was found");
  }
  logger.info("checkout.order_placed", { orderId, totalMinor });
  return { trackingToken, status: "PENDING", created: true };
}

export type OrderTracking = {
  trackingToken: string;
  status: OrderStatus;
  statusReason: string | null;
  currency: string;
  subtotalMinor: number;
  totalMinor: number;
  createdAt: string;
  updatedAt: string;
  lines: { sku: string; name: string; quantity: number; unitPriceMinor: number; lineTotalMinor: number }[];
  history: { status: OrderStatus; at: string }[];
};

/** Returns null unless the order belongs to this session (no enumeration). */
export async function getOrderForOwner(trackingToken: string, sessionId: string | null): Promise<OrderTracking | null> {
  if (!sessionId || !isTrackingToken(trackingToken)) return null;
  const o = await repo.findForOwner(trackingToken, sessionId);
  if (!o) return null;
  return {
    trackingToken: o.trackingToken,
    status: o.status,
    statusReason: o.statusReason,
    currency: o.currency,
    subtotalMinor: o.subtotalMinor,
    totalMinor: o.totalMinor,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
    lines: o.lines,
    history: o.history.map((h) => ({ status: h.toStatus, at: h.createdAt.toISOString() })),
  };
}

export type OrderSummary = { trackingToken: string; status: OrderStatus; totalMinor: number; currency: string; createdAt: string; itemCount: number; title: string };

export async function listOrdersForSession(sessionId: string | null): Promise<OrderSummary[]> {
  if (!sessionId) return [];
  const rows = await repo.findAllForSession(sessionId);
  return rows.map((r) => ({
    trackingToken: r.trackingToken,
    status: r.status,
    totalMinor: r.totalMinor,
    currency: r.currency,
    createdAt: r.createdAt.toISOString(),
    itemCount: r.lines.reduce((n, l) => n + l.quantity, 0),
    title: r.lines.map((l) => l.name).join(", "),
  }));
}
