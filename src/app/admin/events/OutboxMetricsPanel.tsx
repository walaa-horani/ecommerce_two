"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { OutboxMetrics } from "@/shared/events/monitor";

const POLL_MS = 5_000;

function formatAge(ms: number | null): string {
  if (ms === null) return "0s";
  if (ms < 1_000) return `${ms}ms`;
  const s = Math.round(ms / 1_000);
  if (s < 120) return `${s}s`;
  const m = Math.round(s / 60);
  return m < 120 ? `${m}m` : `${Math.round(m / 60)}h`;
}

/**
 * Live outbox health. Polls every 5s, only while the tab is visible; the
 * server caches the metrics for 3s, so many open tabs cost one query set.
 */
export function OutboxMetricsPanel() {
  const [m, setM] = useState<OutboxMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      if (document.visibilityState === "visible") {
        try {
          const res = await fetch("/api/admin/events/metrics", { cache: "no-store" });
          if (res.status === 401) {
            router.push("/admin/login");
            return;
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as OutboxMetrics;
          if (!cancelled) {
            setM(data);
            setError(null);
          }
        } catch (e) {
          if (!cancelled) setError(e instanceof Error ? e.message : "failed to load");
        }
      }
      if (!cancelled) timer = setTimeout(tick, POLL_MS);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        clearTimeout(timer);
        void tick();
      }
    };

    void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);

  const lagWarn = (m?.oldestPendingAgeMs ?? 0) > 30_000;

  return (
    <section aria-label="Outbox metrics" className="mb-6">
      <h2 className="text-sm font-semibold text-ink">Outbox relay</h2>
      {error && <p role="alert" className="mt-2 text-xs text-danger">Could not refresh metrics: {error}</p>}
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Metric label="Pending" value={m ? String(m.pending) : "—"} />
        <Metric label="Oldest pending (lag)" value={m ? formatAge(m.oldestPendingAgeMs) : "—"} tone={lagWarn ? "warn" : undefined} />
        <Metric label="Failed" value={m ? String(m.failed) : "—"} tone={m?.failed ? "bad" : undefined} />
        <Metric label="Published (24h)" value={m ? String(m.published24h) : "—"} />
        <Metric label="Publish rate" value={m ? `${m.publishedLastMinute}/min` : "—"} hint={m ? `5m avg ${m.publishRatePerMin5m}/min` : undefined} />
      </div>

      {m && m.latestFailed.length > 0 && (
        <div className="mt-3 overflow-x-auto rounded-card border border-line bg-white shadow-card">
          <table className="w-full min-w-[760px] text-left text-xs">
            <caption className="px-3 pt-2.5 text-left text-[11px] uppercase tracking-wide text-muted">
              Latest failed publishes (requeue with <code className="font-mono">pnpm outbox:requeue &lt;eventId&gt;</code>)
            </caption>
            <thead className="border-b border-line bg-sky-tint text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2">Event</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Order</th>
                <th className="px-3 py-2">Correlation</th>
                <th className="px-3 py-2">Attempts</th>
                <th className="px-3 py-2">Last attempt</th>
                <th className="px-3 py-2">Last error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {m.latestFailed.map((f) => (
                <tr key={f.id} className="align-top">
                  <td className="px-3 py-2 font-mono text-[11px]" title={f.id}>{f.id.slice(0, 8)}…</td>
                  <td className="px-3 py-2 font-medium text-ink">{f.type}</td>
                  <td className="px-3 py-2 font-mono text-[11px]" title={f.orderId}>{f.orderId.slice(0, 8)}…</td>
                  <td className="px-3 py-2 font-mono text-[11px]" title={f.correlationId}>{f.correlationId.slice(0, 8)}…</td>
                  <td className="px-3 py-2">{f.attempts}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono">{f.lastAttemptAt ? new Date(f.lastAttemptAt).toLocaleTimeString(undefined, { hour12: false }) : "—"}</td>
                  <td className="max-w-sm px-3 py-2 text-danger"><span className="line-clamp-2" title={f.lastError ?? ""}>{f.lastError ?? "—"}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Metric({ label, value, tone, hint }: { label: string; value: string; tone?: "warn" | "bad"; hint?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-3">
      <p className="text-[10px] uppercase tracking-wide text-muted">{label}</p>
      <p className={`mt-1 text-xl font-semibold ${tone === "bad" ? "text-danger" : tone === "warn" ? "text-warning" : "text-ink"}`}>{value}</p>
      {hint && <p className="mt-0.5 text-[10px] text-muted">{hint}</p>}
    </div>
  );
}
