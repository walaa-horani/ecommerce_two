import { Redis, type RedisOptions } from "ioredis";
import { redisEnv } from "@/shared/env";
import { logger } from "@/shared/logger";

/**
 * Default (BullMQ workers): maxRetriesPerRequest null, commands wait for reconnects.
 * Producers that must fail fast while Redis is down pass
 * `{ enableOfflineQueue: false, maxRetriesPerRequest: 1 }` (see the outbox relay).
 */
export function createRedis(options: RedisOptions = {}, url: string = redisEnv().REDIS_URL): Redis {
  const client = new Redis(url, { maxRetriesPerRequest: null, ...options });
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
