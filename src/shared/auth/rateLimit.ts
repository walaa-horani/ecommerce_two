import { sharedRedis } from "@/shared/redis";

/** Fixed-window limiter in Redis. Returns false when the caller is over the limit. */
export async function hitRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const redis = sharedRedis();
  const k = `rl:${key}`;
  const count = await redis.incr(k);
  if (count === 1) await redis.expire(k, windowSeconds);
  return count <= limit;
}
