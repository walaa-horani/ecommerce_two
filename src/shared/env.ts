import { z } from "zod";

/**
 * Server-side environment, validated with Zod. Each getter parses only the
 * keys it needs, so the worker does not require web-only secrets and the
 * build does not require runtime secrets. Error messages list key names only,
 * never values.
 */
function parse<T extends z.ZodType>(schema: T, scope: string): z.infer<T> {
  const result = schema.safeParse(process.env);
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map((i) => i.path.join(".")))];
    throw new Error(`Invalid or missing environment variables for ${scope}: ${keys.join(", ")}`);
  }
  return result.data;
}

const dbSchema = z.object({ DATABASE_URL: z.string().min(1) });
const redisSchema = z.object({ REDIS_URL: z.string().min(1) });
// Session cookies (guest + admin). Checkout needs only this one.
const sessionSchema = z.object({ SESSION_SECRET: z.string().min(32) });
// Admin login only. Format: scrypt:<salt b64url>:<hash b64url>  (generate with `pnpm admin:hash`)
const adminSchema = z.object({
  ADMIN_PASSWORD_HASH: z.string().regex(/^scrypt:[A-Za-z0-9_-]{16,}:[A-Za-z0-9_-]{32,}$/),
});
const paymentSchema = z.object({
  MOCK_PAYMENT_MODE: z.enum(["success", "fail", "random"]).default("success"),
  MOCK_PAYMENT_FAILURE_RATE: z.coerce.number().min(0).max(1).default(0.3),
  MOCK_PAYMENT_DELAY_MS: z.coerce.number().int().min(0).max(30_000).default(0),
});

// Outbox relay worker. All have safe defaults.
const relaySchema = z.object({
  OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(100).default(10),
  OUTBOX_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(25),
  OUTBOX_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(7),
});

let cache: Partial<{
  db: z.infer<typeof dbSchema>;
  redis: z.infer<typeof redisSchema>;
  session: z.infer<typeof sessionSchema>;
  admin: z.infer<typeof adminSchema>;
  payment: z.infer<typeof paymentSchema>;
  relay: z.infer<typeof relaySchema>;
}> = {};

export const dbEnv = () => (cache.db ??= parse(dbSchema, "database"));
export const redisEnv = () => (cache.redis ??= parse(redisSchema, "redis"));
export const sessionEnv = () => (cache.session ??= parse(sessionSchema, "sessions"));
export const adminEnv = () => (cache.admin ??= parse(adminSchema, "admin login"));
export const paymentEnv = () => (cache.payment ??= parse(paymentSchema, "payments"));
export const relayEnv = () => (cache.relay ??= parse(relaySchema, "outbox relay"));
export const isProduction = () => process.env.NODE_ENV === "production";

/** Test helper: forget parsed values after tests mutate process.env. */
export function resetEnvCache(): void {
  cache = {};
}
