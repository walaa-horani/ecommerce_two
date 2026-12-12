import { randomUUID } from "node:crypto";
import type { ChargeRequest, ChargeResult, PaymentProvider } from "./provider";

export type MockMode = "success" | "fail" | "random";

/**
 * Simulates success, failure and latency. Results are memoised per
 * idempotency key, like a real PSP, so retries never double-charge.
 * Memory-only: a worker restart forgets keys (acceptable for a mock).
 */
export class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock";
  private readonly results = new Map<string, Promise<ChargeResult>>();
  /** Number of distinct charges actually executed (used by tests). */
  executedCharges = 0;

  constructor(private readonly opts: { mode: MockMode; failureRate: number; delayMs: number }) {}

  charge(request: ChargeRequest): Promise<ChargeResult> {
    const existing = this.results.get(request.idempotencyKey);
    if (existing) return existing;
    const result = this.execute();
    this.results.set(request.idempotencyKey, result);
    return result;
  }

  private async execute(): Promise<ChargeResult> {
    this.executedCharges += 1;
    if (this.opts.delayMs > 0) await new Promise((r) => setTimeout(r, this.opts.delayMs));
    const fail =
      this.opts.mode === "fail" || (this.opts.mode === "random" && Math.random() < this.opts.failureRate);
    if (fail) return { ok: false, reason: "card_declined" };
    return { ok: true, reference: `mock_${randomUUID()}` };
  }
}
