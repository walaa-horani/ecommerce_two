import { Redis } from "ioredis";
import { redisEnv } from "@/shared/env";
import { logger } from "@/shared/logger";

/** BullMQ workers require maxRetriesPerRequest: null. Commands wait for reconnects. */
export function createRedis(): Redis {
  const client = new Redis(redisEnv().REDIS_URL, { maxRetriesPerRequest: null });
  let lastLog = 0;
  client.on("error", (error: Error) => {
    // ioredis reconnects on its own; log at most every 10s, never the URL.
    if (Date.now() - lastLog > 10_000) {
      lastLog = Date.now();
      logger.warn("redis.connection_error", { code: (error as NodeJS.ErrnoException).code ?? error.name });
    }
  });
  return client;
}

const globalForRedis = globalThis as unknown as { __redis?: Redis };

/** Shared connection for short commands (rate limiting, queue producers). */
export function sharedRedis(): Redis {
  globalForRedis.__redis ??= createRedis();
  return globalForRedis.__redis;
}

export async function closeSharedRedis(): Promise<void> {
  await globalForRedis.__redis?.quit();
  globalForRedis.__redis = undefined;
}
