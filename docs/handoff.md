# Handoff: transactional outbox relay hardening

Branch: `feat/outbox-relay`, from `master` at `54ff251` (PR #1 merged). **Not committed yet.** Read `CLAUDE.md` first.

## State at end of session (2026-12-12)
- `pnpm typecheck` and `pnpm lint` (including boundaries) pass.
- **No test has run yet.** Local Postgres was not available. `.env` points at Neon and Upstash, and the tests TRUNCATE tables, so they must never run against it. Starting a portable Postgres 17 in the scratchpad was blocked by permissions. Redis tests are CI-only: there is no local Redis without Docker or Memurai.
- The migration `20261212000000_outbox_relay_status` has not been applied anywhere. Its SQL equals `prisma migrate diff` (old schema → new schema) plus a backfill.

## Done
- **Premise check:** the brief said checkout publishes straight to the broker. It does not. Every state change already wrote its events with `writeOutbox(tx, …)` inside the same `$transaction` (orders, inventory, payments; notifications publishes nothing). Checkout never touches Redis. That is unchanged and is now covered by an atomicity test.
- **Schema** (`prisma/schema/events.prisma`, expand-only migration). New `OutboxStatus` enum (PENDING | PUBLISHED | FAILED). New columns: `status`, `attempts`, `lastError`, `lastAttemptAt`, `nextAttemptAt`, `claimedBy`, `claimedUntil`, `createdAt`. There are 3 partial indexes (preview feature `partialIndexes`, Prisma 7.10): pending `(seq)`, failed `(seq)`, and open `(aggregateId, seq)`. The backfill sets PUBLISHED where `publishedAt` is set, and `createdAt` = `occurredAt`.
- **Publisher** (`src/shared/events/publisher.ts`). `EventPublisher` interface. The BullMQ implementation has its own fail-fast connection (`enableOfflineQueue: false`, `maxRetriesPerRequest: 1`), so a Redis outage throws instead of hanging. Queues are created only once the connection is ready. **jobId = event id** (unique per consumer queue). Completed jobs are kept 24h as the broker dedupe window.
- **Relay** (`src/shared/events/relay.ts`). The cycle is claim → publish → mark:
  - **Claim:** a short raw-SQL CTE with `FOR UPDATE SKIP LOCKED` sets a lease (`claimedBy`/`claimedUntil`, 60s). Only the oldest open (PENDING or FAILED) row of each aggregate can be claimed, which keeps per-order order across relays.
  - **Publish:** runs outside any transaction.
  - **Mark:** PUBLISHED only after the broker acknowledges, guarded by the lease, and delivery rows are opened in the same transaction.
  - **On error:** `attempts` + 1, `lastError` (scrubbed), and backoff 1s·2^n (capped at 5 min, ±20% jitter). The row becomes FAILED at `OUTBOX_MAX_ATTEMPTS`.
  - **Broker gate:** while Redis is down, nothing is claimed and no attempts are counted. If Redis drops mid-batch, the leases are released.
  - **Shutdown:** the relay finishes the current batch, then releases its leases. A crashed relay's lease expires and its rows are reclaimed.
  - **Logs:** every row-level line carries `correlationId` and `eventId`, and every line carries `relayId`.
- **Retention** (`src/shared/events/retention.ts`). Runs hourly in the relay role. It deletes PUBLISHED rows older than `OUTBOX_RETENTION_DAYS` (default 7) whose deliveries are all PROCESSED, in batches of 1,000, under a `pg_try_advisory_xact_lock`. FAILED rows and rows with DEAD or in-flight deliveries are kept.
- **Requeue:** `pnpm outbox:requeue <eventId>` or `--all-failed` (`src/shared/events/requeue.ts`) moves FAILED rows back to PENDING with attempts reset to 0.
- **Worker roles** (`src/workers/index.ts`). `pnpm worker` runs both roles, `pnpm worker:relay` runs relay + retention, and `pnpm worker:consumers` runs the consumers.
- **Metrics.** `GET /api/admin/events/metrics` (admin cookie, otherwise 401; `no-store`) returns pending, failed, published in the last 24h, oldest pending age (lag), published in the last minute plus the 5-minute average, and the latest 10 FAILED rows (lastError scrubbed, no payload). Metrics are cached in-process for 3s, single-flight. `OutboxMetricsPanel.tsx` polls every 5s, only while the tab is visible. The event table shows the `failed` status.
- **DLQ job id** is now `dlq__<consumer>__<eventId>` (job ids would otherwise collide across consumers).
- **Env:** `relayEnv()` reads `OUTBOX_MAX_ATTEMPTS` (10), `OUTBOX_BATCH_SIZE` (25) and `OUTBOX_RETENTION_DAYS` (7). `.env.example` is updated.

## Tests written (not yet run)
- `tests/outbox.test.ts` (Postgres):
  - **Atomicity:** a temporary trigger rejects the OrderPlaced insert, leaving no order, lines or outbox row; a normal commit writes both.
  - **Concurrency:** concurrent claims are disjoint; two relays over 60 events publish each exactly once, in seq order per aggregate.
  - **Resilience:** with Redis down (dead URL), checkout succeeds, the row stays PENDING and attempts stay 0; a broker drop mid-batch releases claims; errors back off and become FAILED, a FAILED row blocks its aggregate, and requeue unblocks it.
- `tests/outbox.redis.test.ts` (CI):
  - **Outage recovery:** a row is published after Redis returns, and each consumer queue holds a job with id = event id.
  - **Crash safety:** a relay publishes and dies before marking; once its lease expires another relay publishes again; there is one job per queue and the consumer reserves stock once.
- `tests/access.test.ts`: the metrics route returns 401 for anonymous, forged and guest callers; an admin gets 200 with no email or payload.
- `tests/pipeline.redis.test.ts` and `tests/helpers/pipeline.ts` are moved to the new API and `status`.
- `ci.yml` is unchanged: it already runs `pnpm test` with Postgres 17 + Redis 7 and `RUN_REDIS_TESTS=1`.

## Decisions
- **Lease-based claim** (two short transactions) instead of holding row locks during Redis I/O.
- **Strict per-aggregate order:** a FAILED head blocks later events of the same order. This shows up as lag plus a failed row; fix the cause, then run `outbox:requeue`.
- A broker outage does not burn attempts, so a long outage cannot mass-fail rows. Only errors seen while the broker is up count.
- Timestamps are `timestamp without time zone` holding UTC. Raw SQL uses `now() AT TIME ZONE 'UTC'`, and `writeOutbox` sets `createdAt` and `nextAttemptAt` from the app, because DB defaults depend on the session time zone.
- **No `cd.yml`.** The user chose this: CD is still deferred per CLAUDE.md. The future deploy order is `prisma migrate deploy`, then web, then `worker:consumers` and `worker:relay` (scale independently).
- `publishError` is deprecated but kept (expand-only). Drop it in a later contract migration once no old relay is running.

## Known gaps
- Module `processed_events` inboxes still grow without bound (retention covers only the outbox; deliveries cascade).
- The DLQ (BullMQ) has no replay UI. Outbox FAILED rows have only the CLI requeue.
- The metrics count of published rows in the last 24h is an index range count. It is fine at the current scale; at very high volume, move to a rollup.
- `CREATE INDEX` in the migration is not `CONCURRENTLY`. The table is small today; use concurrent builds if it is ever large at deploy time.

## Next steps
1. Run the tests against a throwaway Postgres (never the `.env` Neon DB):
   `DATABASE_URL=postgresql://…/test pnpm db:deploy && DATABASE_URL=… pnpm test`. Fix anything that fails.
2. Commit, push `feat/outbox-relay`, open a PR into `master`, get CI green (the first real run of both Redis suites), then merge.
3. Then: a real payment provider (Stripe) with webhooks and a persisted idempotency key; retention for `processed_events`; DLQ replay from `/admin/events`; a checkout rate limit; CD.
