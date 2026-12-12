-- Expand-only: new enum, nullable or defaulted columns, new indexes, data backfill.
-- Nothing is dropped or renamed ("publishError" stays until a later contract migration),
-- so code from the previous release keeps working while this one rolls out.

-- CreateEnum
CREATE TYPE "events"."OutboxStatus" AS ENUM ('PENDING', 'PUBLISHED', 'FAILED');

-- AlterTable
ALTER TABLE "events"."outbox" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "claimedBy" TEXT,
ADD COLUMN     "claimedUntil" TIMESTAMP(3),
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "lastAttemptAt" TIMESTAMP(3),
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "status" "events"."OutboxStatus" NOT NULL DEFAULT 'PENDING';

-- Backfill: rows the previous relay already published; creation time from occurredAt.
UPDATE "events"."outbox" SET "status" = 'PUBLISHED' WHERE "publishedAt" IS NOT NULL;
UPDATE "events"."outbox" SET "createdAt" = "occurredAt", "nextAttemptAt" = "occurredAt";

-- CreateIndex
CREATE INDEX "outbox_pending_seq_idx" ON "events"."outbox"("seq") WHERE (status = 'PENDING');

-- CreateIndex
CREATE INDEX "outbox_failed_seq_idx" ON "events"."outbox"("seq") WHERE (status = 'FAILED');

-- CreateIndex
CREATE INDEX "outbox_open_aggregate_seq_idx" ON "events"."outbox"("aggregateId", "seq") WHERE (status IN ('PENDING', 'FAILED'));
