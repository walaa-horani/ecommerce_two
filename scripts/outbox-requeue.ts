// Usage: pnpm outbox:requeue <eventId>   |   pnpm outbox:requeue --all-failed
// Moves FAILED outbox rows back to PENDING so the relay publishes them again.
import { z } from "zod";
import { disconnectDb } from "../src/shared/db/prisma";
import { requeueFailed } from "../src/shared/events/requeue";

const arg = process.argv[2];
const target = arg === "--all-failed"
  ? ({ all: true } as const)
  : z.object({ eventId: z.uuid() }).safeParse({ eventId: arg }).success
    ? { eventId: arg as string }
    : null;

if (!target) {
  console.error('Provide an event id (uuid) or --all-failed: pnpm outbox:requeue <eventId>');
  process.exit(1);
}

requeueFailed(target)
  .then((n) => console.log(`requeued ${n} row(s)`))
  .catch((error: unknown) => {
    console.error("requeue failed:", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
