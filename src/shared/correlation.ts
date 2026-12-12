import { randomUUID } from "node:crypto";

const VALID = /^[A-Za-z0-9-]{8,64}$/;

/** Accept a caller-supplied correlation id only if it is well formed. */
export function resolveCorrelationId(incoming: string | null | undefined): string {
  return incoming && VALID.test(incoming) ? incoming : randomUUID();
}

export const CORRELATION_HEADER = "x-correlation-id";
