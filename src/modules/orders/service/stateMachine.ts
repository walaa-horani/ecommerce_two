/**
 * Order lifecycle. Only events move an order; every transition is checked
 * here and applied with a status guard in the repository.
 *
 *   PENDING ──StockReserved──▶ STOCK_RESERVED ──PaymentCaptured──▶ PAID ──StockCommitted──▶ CONFIRMED
 *      │                            │
 *      └─StockReservationFailed─▶ FAILED      └─PaymentFailed─▶ CANCELLED (compensation: release stock)
 */
export const ORDER_STATUSES = ["PENDING", "STOCK_RESERVED", "PAID", "CONFIRMED", "FAILED", "CANCELLED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

const allowed: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ["STOCK_RESERVED", "FAILED"],
  STOCK_RESERVED: ["PAID", "CANCELLED"],
  PAID: ["CONFIRMED"],
  CONFIRMED: [],
  FAILED: [],
  CANCELLED: [],
};

export class InvalidTransitionError extends Error {
  constructor(public readonly from: OrderStatus, public readonly to: OrderStatus) {
    super(`invalid order transition ${from} -> ${to}`);
    this.name = "InvalidTransitionError";
  }
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return allowed[from].includes(to);
}

export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

export const isTerminal = (s: OrderStatus) => allowed[s].length === 0;
