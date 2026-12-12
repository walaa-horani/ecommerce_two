import { Suspense } from "react";
import { requireAdmin } from "@/shared/auth/session";
import { logoutAction } from "../actions";
import { EventsMonitor } from "./EventsMonitor";
import { OutboxMetricsPanel } from "./OutboxMetricsPanel";

async function Gate() {
  // Server-side gate (proxy.ts redirects first; this is defence in depth).
  // Non-admins get a 404 before any data is read or any admin UI renders.
  await requireAdmin();
  return (
    <>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Event monitor</h1>
          <p className="mt-1 text-xs text-muted">Live outbox and delivery status. Payloads are never shown.</p>
        </div>
        <form action={logoutAction}>
          <button type="submit" className="h-9 rounded-full border border-line bg-white px-4 text-xs">Sign out</button>
        </form>
      </div>
      <div className="mt-6">
        <OutboxMetricsPanel />
        <EventsMonitor />
      </div>
    </>
  );
}

export default function AdminEventsPage() {
  return (
    <div className="mx-auto max-w-7xl px-5 py-8">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-white" aria-busy />}>
        <Gate />
      </Suspense>
    </div>
  );
}
