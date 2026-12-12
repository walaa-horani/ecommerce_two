/**
 * Payment provider port. Swap MockPaymentProvider for a real adapter
 * (Stripe, Adyen, ...) without touching handlers. Implementations MUST honour
 * `idempotencyKey`: the same key never charges twice and returns the same result.
 */
export type ChargeRequest = { idempotencyKey: string; amountMinor: number; currency: string };
export type ChargeResult = { ok: true; reference: string } | { ok: false; reason: string };

export interface PaymentProvider {
  readonly name: string;
  charge(request: ChargeRequest): Promise<ChargeResult>;
}
