import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { db } from "@/shared/db/prisma";
import { relayEnv } from "@/shared/env";
import { logger, scrub, withLogContext } from "@/shared/logger";
import { BrokerUnavailableError, type EventEnvelope, type EventPublisher } from "./publisher";
import { consumersFor } from "./subscriptions";

/**
 * Outbox relay: the ONLY path from the database to the broker.
 *
 * 1. claim   - short tx: pick due PENDING rows in seq order with
 *              FOR UPDATE SKIP LOCKED and stamp a lease (claimedBy/claimedUntil).
 *              Only the oldest open row of each aggregate is eligible, so
 *              events of one order are published in order across relays.
 * 2. publish - outside any tx, one row at a time.
 * 3. mark    - PUBLISHED only after the broker acknowledged. On error:
 *              attempts+1, lastError, exponential backoff; FAILED at max attempts.
 *
 * A relay that dies holding a lease simply lets it expire; the row is then
 * reclaimed. Publish-then-crash-before-mark re-publishes the same event id:
 * at-least-once, deduped by the broker (jobId) and by consumer inboxes.
 */

type ClaimedRow = {
  id: string;
  seq: bigint;
  type: string;
  version: number;
  aggregateId: string;
  correlationId: string;
  causationId: string | null;
  occurredAt: Date;
  payload: unknown;
  attempts: number;
};

export type RelayOptions = {
  relayId: string;
  batchSize: number;
  maxAttempts: number;
  leaseMs: number;
};

export type RelayResult = { claimed: number; published: number; retried: number; failed: number; brokerUnavailable: boolean };

export function newRelayId(): string {
  return `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
}

export function relayOptions(overrides: Partial<RelayOptions> = {}): RelayOptions {
  const env = relayEnv();
  return {
    relayId: overrides.relayId ?? newRelayId(),
    batchSize: overrides.batchSize ?? env.OUTBOX_BATCH_SIZE,
    maxAttempts: overrides.maxAttempts ?? env.OUTBOX_MAX_ATTEMPTS,
    leaseMs: overrides.leaseMs ?? 60_000,
  };
}

/** 1s, 2s, 4s ... capped at 5 min, with +-20% jitter so relays do not retry in lockstep. */
export function backoffMs(attempts: number): number {
  const base = Math.min(1_000 * 2 ** Math.max(attempts - 1, 0), 300_000);
  return Math.round(base * (0.8 + Math.random() * 0.4));
}

/**
 * Claim up to `batchSize` due rows. Timestamps are `timestamp without time zone`
 * holding UTC (Prisma convention), hence `now() AT TIME ZONE 'UTC'`.
 */
export async function claimBatch(opts: Pick<RelayOptions, "relayId" | "batchSize" | "leaseMs">): Promise<ClaimedRow[]> {
  const leaseSeconds = opts.leaseMs / 1000;
  return db().$queryRaw<ClaimedRow[]>`
    WITH picked AS (
      SELECT o."id"
      FROM "events"."outbox" o
      WHERE o."status" = 'PENDING'
        AND o."publishedAt" IS NULL
        AND o."nextAttemptAt" <= (now() AT TIME ZONE 'UTC')
        AND (o."claimedUntil" IS NULL OR o."claimedUntil" < (now() AT TIME ZONE 'UTC'))
        AND NOT EXISTS (
          SELECT 1 FROM "events"."outbox" p
          WHERE p."aggregateId" = o."aggregateId"
            AND p."seq" < o."seq"
            AND p."status" IN ('PENDING', 'FAILED')
        )
      ORDER BY o."seq"
      LIMIT ${opts.batchSize}
      FOR UPDATE OF o SKIP LOCKED
    )
    UPDATE "events"."outbox" u
    SET "claimedBy" = ${opts.relayId},
        "claimedUntil" = (now() AT TIME ZONE 'UTC') + make_interval(secs => ${leaseSeconds}::double precision)
    FROM picked
    WHERE u."id" = picked."id"
    RETURNING u."id", u."seq", u."type", u."version", u."aggregateId", u."correlationId",
              u."causationId", u."occurredAt", u."payload", u."attempts"`;
}

export function toEnvelope(row: ClaimedRow): EventEnvelope {
  return {
    id: row.id,
    type: row.type,
    version: row.version,
    occurredAt: row.occurredAt.toISOString(),
    correlationId: row.correlationId,
    causationId: row.causationId,
    aggregateId: row.aggregateId,
    payload: row.payload,
  };
}

/** Mark one row PUBLISHED (guarded by our lease) and open its delivery rows. */
export async function markPublished(row: ClaimedRow, relayId: string): Promise<boolean> {
  const consumers = consumersFor(row.type);
  return db().$transaction(async (tx) => {
    const res = await tx.outboxEvent.updateMany({
      where: { id: row.id, claimedBy: relayId, status: "PENDING" },
      data: {
        status: "PUBLISHED",
        publishedAt: new Date(),
        lastAttemptAt: new Date(),
        attempts: row.attempts + 1,
        claimedBy: null,
        claimedUntil: null,
      },
    });
    if (res.count === 0) return false; // lease lost: another relay owns it now
    if (consumers.length > 0) {
      await tx.eventDelivery.createMany({
        data: consumers.map((consumer) => ({ eventId: row.id, consumer })),
        skipDuplicates: true,
      });
    }
    return true;
  });
}

async function recordFailure(row: ClaimedRow, opts: RelayOptions, error: unknown): Promise<"retried" | "failed"> {
  const attempts = row.attempts + 1;
  const failed = attempts >= opts.maxAttempts;
  const now = new Date();
  await db().outboxEvent.updateMany({
    where: { id: row.id, claimedBy: opts.relayId, status: "PENDING" },
    data: {
      attempts,
      lastError: scrub(error instanceof Error ? error.message : String(error), 500),
      lastAttemptAt: now,
      status: failed ? "FAILED" : "PENDING",
      ...(failed ? {} : { nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)) }),
      claimedBy: null,
      claimedUntil: null,
    },
  });
  return failed ? "failed" : "retried";
}

/** Give back every lease this relay holds on unpublished rows (shutdown / broker loss). */
export async function releaseClaims(relayId: string): Promise<number> {
  const res = await db().outboxEvent.updateMany({
    where: { claimedBy: relayId, status: "PENDING" },
    data: { claimedBy: null, claimedUntil: null },
  });
  return res.count;
}

/** Claim one batch and publish it. Never throws for a single bad row. */
export async function relayOnce(publisher: EventPublisher, opts: RelayOptions): Promise<RelayResult> {
  const result: RelayResult = { claimed: 0, published: 0, retried: 0, failed: 0, brokerUnavailable: false };
  // Broker gate: during an outage claim nothing, so no attempts are burned.
  if (!publisher.isReady()) return { ...result, brokerUnavailable: true };

  const rows = await claimBatch(opts);
  result.claimed = rows.length;

  for (const row of rows) {
    const consumers = consumersFor(row.type);
    const outcome = await withLogContext({ correlationId: row.correlationId, eventId: row.id }, async () => {
      try {
        await publisher.publish(toEnvelope(row), consumers);
      } catch (error) {
        if (error instanceof BrokerUnavailableError || !publisher.isReady()) {
          logger.warn("relay.broker_lost", { type: row.type });
          return "broker_down" as const;
        }
        const status = await recordFailure(row, opts, error);
        const fields = { type: row.type, attempts: row.attempts + 1, error: scrub(String(error), 300) };
        if (status === "failed") logger.error("relay.failed_permanently", fields);
        else logger.warn("relay.publish_failed", fields);
        return status;
      }
      const marked = await markPublished(row, opts.relayId);
      if (marked) logger.info("relay.published", { type: row.type, seq: row.seq.toString(), consumers });
      else logger.warn("relay.lease_lost", { type: row.type });
      return "published" as const;
    });

    if (outcome === "broker_down") {
      // Hand the rest of the batch back without counting an attempt.
      await releaseClaims(opts.relayId);
      result.brokerUnavailable = true;
      break;
    }
    result[outcome] += 1;
  }
  return result;
}

/**
 * Poll the outbox until `signal` aborts. A busy batch loops at once; idle or
 * broker-down waits. On abort the current batch finishes, then any lease
 * still held is released so another relay can pick the rows up immediately.
 */
export async function runRelay(
  publisher: EventPublisher,
  signal: AbortSignal,
  overrides: Partial<RelayOptions> & { idleMs?: number } = {},
): Promise<void> {
  const opts = relayOptions(overrides);
  const idleMs = overrides.idleMs ?? 250;
  await withLogContext({ relayId: opts.relayId }, async () => {
    logger.info("relay.started", { batchSize: opts.batchSize, maxAttempts: opts.maxAttempts });
    let brokerDown = false;
    while (!signal.aborted) {
      try {
        const r = await relayOnce(publisher, opts);
        if (r.brokerUnavailable !== brokerDown) {
          brokerDown = r.brokerUnavailable;
          if (brokerDown) logger.warn("relay.broker_unavailable");
          else logger.info("relay.broker_recovered");
        }
        if (r.brokerUnavailable) await sleep(1_000, signal);
        else if (r.claimed === 0) await sleep(idleMs, signal);
      } catch (error) {
        logger.error("relay.batch_failed", { error: scrub(String(error)) });
        await sleep(2_000, signal);
      }
    }
    try {
      const released = await releaseClaims(opts.relayId);
      logger.info("relay.stopped", { released });
    } catch (error) {
      // Leases expire on their own; nothing is lost.
      logger.error("relay.release_failed", { error: scrub(String(error)) });
    }
  });
}

export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
  });
}
