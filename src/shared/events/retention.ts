import { db } from "@/shared/db/prisma";
import { relayEnv } from "@/shared/env";
import { logger, scrub } from "@/shared/logger";
import { sleep } from "./relay";

const RETENTION_LOCK = "events.outbox.retention";
const BATCH = 1_000;

/**
 * Delete PUBLISHED outbox rows older than `olderThanDays` whose deliveries all
 * reached PROCESSED (or that had no subscribers). Deliveries cascade.
 * Never touches PENDING or FAILED rows, nor rows with a DEAD / in-flight
 * delivery (kept for investigation). Also bounds how long payload PII
 * (e.g. OrderPlaced.contactEmail) stays in the outbox.
 *
 * Each batch takes a transaction-scoped advisory lock, so with several worker
 * instances only one deletes at a time.
 */
export async function purgePublished(olderThanDays: number = relayEnv().OUTBOX_RETENTION_DAYS): Promise<number> {
  let total = 0;
  for (;;) {
    const deleted = await db().$transaction(async (tx) => {
      const [lock] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext(${RETENTION_LOCK})) AS ok`;
      if (!lock?.ok) return -1;
      return tx.$executeRaw`
        DELETE FROM "events"."outbox"
        WHERE "id" IN (
          SELECT x."id" FROM "events"."outbox" x
          WHERE x."status" = 'PUBLISHED'
            AND x."publishedAt" < (now() AT TIME ZONE 'UTC') - make_interval(days => ${olderThanDays}::int)
            AND NOT EXISTS (
              SELECT 1 FROM "events"."deliveries" d
              WHERE d."eventId" = x."id" AND d."status" <> 'PROCESSED'
            )
          ORDER BY x."publishedAt"
          LIMIT ${BATCH}
        )`;
    });
    if (deleted < 0) break; // another instance is purging
    total += deleted;
    if (deleted < BATCH) break;
  }
  return total;
}

/** Run the purge now and then every `everyMs` until `signal` aborts. */
export async function runRetention(signal: AbortSignal, everyMs = 3_600_000): Promise<void> {
  while (!signal.aborted) {
    try {
      const purged = await purgePublished();
      if (purged > 0) logger.info("outbox.retention_purged", { purged });
    } catch (error) {
      logger.error("outbox.retention_failed", { error: scrub(String(error)) });
    }
    await sleep(everyMs, signal);
  }
}
