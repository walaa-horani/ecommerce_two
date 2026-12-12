import { paymentEnv } from "@/shared/env";
import { MockPaymentProvider } from "./mockProvider";
import type { PaymentProvider } from "./provider";

let provider: PaymentProvider | null = null;

export function getPaymentProvider(): PaymentProvider {
  if (!provider) {
    const env = paymentEnv();
    provider = new MockPaymentProvider({
      mode: env.MOCK_PAYMENT_MODE,
      failureRate: env.MOCK_PAYMENT_FAILURE_RATE,
      delayMs: env.MOCK_PAYMENT_DELAY_MS,
    });
  }
  return provider;
}

/** Test seam: inject a provider. */
export function setPaymentProvider(next: PaymentProvider | null): void {
  provider = next;
}
