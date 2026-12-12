# CLAUDE.md

Production E-commerce — modular monolith. Keep this file short; details live in `.claude/rules/*.md` (path-scoped).

## Stack & Tooling
- Next.js 16.5 (App Router), TypeScript, Tailwind CSS, Prisma, PostgreSQL (Neon), Redis, BullMQ.
- Package manager: `pnpm` only. Never run `npm` or `yarn`. No Docker.
- TypeScript `strict: true`. No `any`, no `@ts-ignore`; use `unknown` + narrowing or Zod parsing.
- Validate every external input (HTTP, events, job payloads) with Zod at the boundary.
- Money is integer minor units. Never use floats for prices or totals.
- Secrets come from env only; never log secrets, tokens, or PII.

## Data Integrity (Prisma)
- Any write touching more than one row/table MUST use `prisma.$transaction`.
- Stock decrement and payment state changes: atomic update with a guard
  (`updateMany` with a `where` condition) or row lock; never read-modify-write.
- Prisma is used only inside the owning module's `repository/` layer.
- Every module owns its tables. A module never queries another module's tables.
- Schema changes go through `prisma migrate`; never edit applied migrations.

## Modular Monolith Boundaries
```
src/modules/{catalog,orders,inventory,payments,notifications}/
  index.ts        # ONLY public surface (types + service functions)
  service/        # business logic
  repository/     # Prisma access
  handlers/       # event consumers
src/shared/events/  # event bus, event contracts, outbox
src/app/            # routes/UI: thin, calls module public API only
src/workers/        # worker process entry (relay + consumers), run with `pnpm worker`
```
- Business logic lives ONLY under `src/modules/`. Route handlers/pages stay thin.
- ZERO direct imports between modules, including types and `index.ts`.
- Modules may import only from `src/shared/*` and their own folder.
- Cross-module communication is strictly via the event bus (`src/shared/events`).
- Enforce with ESLint `no-restricted-imports` per module. CI fails on violations.

## Event-Driven Rules (BullMQ)
- All async messaging between modules goes through the central event bus on BullMQ. No ad-hoc queues in modules.
- Event contract: `{ id, type, version, occurredAt, correlationId, payload }`.
  Types are past-tense facts (`OrderPlaced`, `StockReserved`, `PaymentCaptured`).
  Contracts live in `src/shared/events`; breaking changes require a new `version`.
- Publish via Transactional Outbox: write the event to the outbox in the SAME
  Prisma transaction as the state change; a relay publishes to BullMQ.
- Consumers MUST be idempotent (dedupe by event `id`); delivery is at-least-once.
- Jobs: bounded retries with exponential backoff; failures go to a dead-letter queue.
- Propagate `correlationId` through every event, job, and log line.
- Multi-step flows (checkout) use Saga with compensating events, never cross-module transactions.
- Checkout is eventually consistent: persist order, publish event, respond immediately.
- Workers run in a separate process from Next.js; never run workers inside route handlers.

## Workflow
- One feature = one branch, then a PR into `master`. Never commit to `master` directly.
- CI (GitHub Actions, `.github/workflows/ci.yml`) must pass before merge: typecheck, lint, boundary check, tests, build. CD is deferred (no `cd.yml` yet).
- Tests only where they pay off: security, billing, tenant isolation, concurrency
  (stock races, double payments, duplicate events). Skip low-value tests.
- After each feature, or when the session gets long, write `docs/handoff.md`
  (done, in progress, decisions, next steps) so a fresh agent can continue.

## Never
- Import across modules, bypass the event bus, or share Prisma models between modules.
- Add dependencies without need; prefer what the stack already provides.
- Touch files outside the task scope.
