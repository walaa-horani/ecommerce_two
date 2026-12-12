# Handoff: initial store + event-driven checkout

Branch: `feat/initial-store-pipeline` (latest `b347607`), pushed to `origin` (github.com/walaa-horani/ecommerce_two). Read `CLAUDE.md` first.

**Repo state at end of session (2026-12-12), resolve before the next feature:**
- `master` exists only locally (`a1b11e8`, the scaffold commit). GitHub has no `master`, and the GitHub default branch is currently `feat/initial-store-pipeline`.
- `.env.example` restored and committed (`b347607`).
- No PR yet, so CI has never run (the Redis e2e test is untested). Branch protection is not set.

## Done
- **Storefront** (`src/app/(store)`), styled with tokens from `public/prototype.png` (`src/app/globals.css` `@theme`). Pages: home `/`, `/catalogue` (search, sort, pagination), `/products/[slug]`, `/cart`, `/orders`, `/orders/[token]` (live status timeline). Product photos are SVG jar placeholders (`_components/ProductJar.tsx`).
- **Non-blocking checkout** `POST /api/checkout`: Zod body, same-origin check, server pricing via `catalog.priceItems`, then `orders.placeOrder` writes order + lines + `OrderPlaced` outbox row in ONE `$transaction` and returns 202. Idempotency: unique `(sessionId, idempotencyKey)` + request hash (409 on mismatch). The client keeps the key per cart in sessionStorage.
- **Modules** `src/modules/{catalog,inventory,orders,payments,notifications}`. Each has `index.ts` (public API), `service/`, `repository/` (only Prisma user), and `handlers/`. Each owns one Postgres schema (`prisma/schema/*.prisma`, multiSchema).
- **Event bus** `src/shared/events`: versioned Zod contracts (`contracts.ts`), outbox (`outbox.ts`), relay with `FOR UPDATE SKIP LOCKED` to one BullMQ queue per consumer (`relay.ts`), consumers with 5 attempts and exponential backoff, then `dead-letter` queue plus `events.deliveries` = DEAD (`bus.ts`), admin read model (`monitor.ts`).
- **Worker process** `src/workers/index.ts` (`pnpm worker`): relay + 4 consumers. Never imported by Next.
- **Saga** (orders coordinates, all v1): OrderPlaced → StockReserved | StockReservationFailed → PaymentRequested → PaymentCaptured | PaymentFailed → OrderPaid → StockCommitted → OrderConfirmed. On payment failure, OrderCancelled → inventory releases stock (StockReleased). OrderFailed, OrderConfirmed and OrderCancelled go to notifications. State machine: `orders/service/stateMachine.ts`.
- **Admin**: `/admin/login` (scrypt hash in env, Redis rate limit 5/15min/IP) and `/admin/events` (live feed, trace by correlationId, retries/errors, never payloads). Gated by `src/proxy.ts` (307), the page's `requireAdmin` (404), and the API's 401.
- **CI** `.github/workflows/ci.yml` on PRs and pushes to `master`: frozen install, `pnpm audit --prod --audit-level high`, prisma generate + migrate deploy, typecheck, lint (boundaries), tests on Postgres 17 + Redis 7 services, build. Actions pinned by SHA; `contents: read`; cancels superseded runs.
- **Tests** (`tests/`): concurrency (last unit → one winner; 10 buyers for 3 units → 3), idempotency (checkout replay, duplicate events → one reservation / charge / notification, compensation, correlation chain), ESLint boundary, access control, and a Redis end-to-end relay → BullMQ → DLQ test (CI only).
- **Verified locally:** typecheck, lint and build green. 29 tests pass against a throwaway Postgres 17. Curl smoke test against `next start` covered 202/200 idempotent replay, 403 cross-origin, 400 bad body, 401 admin API, and owner-only tracking.

## In progress / known gaps (honest)
- **Not run locally:** the Redis e2e test (`tests/pipeline.redis.test.ts`) and the worker against a live Redis. The first CI run is their first real run.
- **UI:** not compared pixel by pixel with the prototype. The prototype has no order-tracking page, so it was designed from the prototype's tokens. Discount code, newsletter and blog are inert placeholders.
- **PII:** `contactEmail` sits in the `OrderPlaced` payload in `events.outbox` with no retention or cleanup. Payloads are never selected for admin, and logs redact emails.
- **Payments:** the mock provider dedupes idempotency keys in memory. A worker crash between charge and finalize, plus a restart, could re-charge in the mock. A real PSP idempotency key (`order_<id>`) closes this.
- **Notifications:** at-least-once. A crash after send and before commit resends once. The row lock is held during send.
- **Security:** the login rate limit and the origin check trust `x-forwarded-for` / `x-forwarded-host` (needs a trusted proxy). No rate limit on checkout. Single shared admin password, no MFA, no audit log.
- **Ownership:** guest-session based, so clearing cookies loses access to orders. No accounts yet.
- **Growth:** `outbox`, `deliveries` and `processed_events` grow unbounded. No DLQ replay tool.
- **Boundaries:** one Prisma client can reach every schema. Table ownership is enforced by convention plus import rules, not DB roles.
- **Build:** `next build` needs a reachable DB (catalog uses `'use cache'` prerender). `prisma/seed.ts` writes catalog and inventory tables directly (tooling).
- **Repo:** no CD. `master` not on GitHub yet. Branch protection not set.

## Decisions
- New `catalog` module (CLAUDE.md updated). The checkout route composes `catalog.priceItems` → `orders.placeOrder` through public APIs only.
- Inbox per module (`processed_events`, PK `(eventId, consumer)`). The claim runs in the same tx as the effect and the outbox write.
- Stock uses `updateMany WHERE available >= qty` plus CHECK constraints in the migration. Payment uses a guarded PENDING→PROCESSING, the provider call, then claim + final status + event.
- Invalid transitions throw `PermanentEventError`: dead-lettered immediately, not retried.
- Env is validated per scope (`src/shared/env.ts`): checkout needs only `SESSION_SECRET`; `ADMIN_PASSWORD_HASH` (a scrypt hash, never the plain password) is read only by admin login.
- `effect` overridden to 3.22.6 in `pnpm-workspace.yaml` (high CVE via `@prisma/config`). Node pinned to 24 via `devEngines.runtime`.
- Do not break: the outbox stays in the same tx; consumers stay idempotent; no cross-module imports (lint enforces); new event versions get a new catalog entry.

## Env and commands
- Env (see `.env.example`): `DATABASE_URL`, `DIRECT_URL`, `REDIS_URL`, `SESSION_SECRET` (≥32 chars), `ADMIN_PASSWORD_HASH` (`pnpm admin:hash "<pw>"`), `MOCK_PAYMENT_MODE` (success|fail|random), `MOCK_PAYMENT_FAILURE_RATE`, `MOCK_PAYMENT_DELAY_MS`.
- Setup: `pnpm install`, `cp .env.example .env`, `pnpm db:deploy` (or `pnpm db:migrate`), `pnpm db:seed`.
- Run: `pnpm dev` and, in a second terminal, `pnpm worker`. Redis on Windows without Docker: Memurai, WSL, or a hosted `rediss://` URL.
- Check: `pnpm typecheck`, `pnpm lint`, `pnpm test` (DB tests skip without `DATABASE_URL`; Redis e2e needs `RUN_REDIS_TESTS=1`).

## Next steps
1. Finish the repo setup:
   - Push the feature branch if `b347607` is not on `origin` yet.
   - `git push origin master`, then `gh repo edit --default-branch master`.
   - `gh pr create --base master --head feat/initial-store-pipeline`.
   - Get CI green, merge, then enable branch protection on `master` (PR required, `ci` check required, up to date, no force push, include admins).
   - Start the next feature on a new branch from the updated `master`.
2. Real payment provider adapter (e.g. Stripe) behind `PaymentProvider`, with webhooks and a persisted idempotency key.
3. Operability: outbox / inbox / PII retention jobs, DLQ replay from `/admin/events`, and checkout rate limiting. Then CD (`cd.yml`: migrate → web → workers).
