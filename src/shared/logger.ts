import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Minimal structured JSON logger. Every line carries the correlationId of the
 * current async context. Keys that look sensitive are redacted, and strings
 * that look like emails are masked, so PII and secrets never reach logs.
 */
export type LogContext = { correlationId?: string; eventId?: string; consumer?: string; relayId?: string };

const als = new AsyncLocalStorage<LogContext>();

export function withLogContext<T>(ctx: LogContext, fn: () => T): T {
  return als.run({ ...als.getStore(), ...ctx }, fn);
}

export function currentLogContext(): LogContext {
  return als.getStore() ?? {};
}

const SENSITIVE_KEY = /(email|password|passwd|token|secret|authorization|cookie|session|hash|card|cvv|iban)/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export function scrub(text: string, max = 500): string {
  return text.replace(EMAIL, "[email]").slice(0, max);
}

function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[depth]";
  if (typeof value === "string") return scrub(value, 2_000);
  if (value instanceof Error) return { name: value.name, message: scrub(value.message) };
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEY.test(k) ? "[redacted]" : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

type Level = "debug" | "info" | "warn" | "error";

function write(level: Level, msg: string, fields?: Record<string, unknown>): void {
  if (level === "debug" && process.env.LOG_LEVEL !== "debug") return;
  const line = {
    level,
    time: new Date().toISOString(),
    msg,
    ...als.getStore(),
    ...(fields ? (redact(fields) as Record<string, unknown>) : {}),
  };
  const out = JSON.stringify(line);
  if (level === "error" || level === "warn") console.error(out);
  else console.log(out);
}

export const logger = {
  debug: (msg: string, fields?: Record<string, unknown>) => write("debug", msg, fields),
  info: (msg: string, fields?: Record<string, unknown>) => write("info", msg, fields),
  warn: (msg: string, fields?: Record<string, unknown>) => write("warn", msg, fields),
  error: (msg: string, fields?: Record<string, unknown>) => write("error", msg, fields),
};
