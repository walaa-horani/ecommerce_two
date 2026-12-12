"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { EventView } from "@/shared/events/monitor";

type Feed = { events: EventView[]; stats: { pending: number; dead: number; retrying: number } };

const statusCls: Record<string, string> = {
  pending: "bg-line text-body",
  failed: "bg-brand-soft text-danger",
  published: "bg-sky-soft text-periwinkle",
  processing: "bg-sky-soft text-periwinkle",
  retrying: "bg-[#fdf1dc] text-warning",
  processed: "bg-[#e5f6ee] text-success",
  dead: "bg-brand-soft text-danger",
};

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString(undefined, { hour12: false }) + "." + String(new Date(iso).getMilliseconds()).padStart(3, "0") : "—");

/** Live event feed (polls every 2s). Click a correlation id to trace one order's chain. */
export function EventsMonitor() {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [trace, setTrace] = useState("");
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);

  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    const qs = trace ? `?correlationId=${encodeURIComponent(trace)}&limit=200` : "?limit=150";
    const tick = () => {
      fetch(`/api/admin/events${qs}`, { cache: "no-store" })
        .then(async (res) => {
          if (cancelled) return;
          if (res.status === 401) {
            router.push("/admin/login");
            return;
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as Feed;
          if (!cancelled) {
            setFeed(data);
            setError(null);
          }
        })
        .catch((e: unknown) => {
          if (!cancelled) setError(e instanceof Error ? e.message : "failed to load");
        });
    };
    const first = setTimeout(tick, 0);
    const interval = paused ? undefined : setInterval(tick, 2000);
    return () => {
      cancelled = true;
      clearTimeout(first);
      if (interval) clearInterval(interval);
    };
  }, [trace, paused, router]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <form
          className="flex flex-1 items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setTrace(input.trim());
          }}
        >
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Trace by correlationId…" maxLength={64}
            className="h-9 w-full max-w-md rounded-full border border-line bg-white px-4 font-mono text-xs" />
          <button type="submit" className="h-9 rounded-full bg-brand px-4 text-xs font-medium text-white">Trace</button>
          {trace && <button type="button" onClick={() => { setTrace(""); setInput(""); }} className="h-9 rounded-full border border-line bg-white px-4 text-xs">Show all</button>}
        </form>
        <button type="button" onClick={() => setPaused((p) => !p)} className="h-9 rounded-full border border-line bg-white px-4 text-xs">{paused ? "Resume" : "Pause"}</button>
      </div>

      {feed && (
        <div className="mt-4 grid grid-cols-3 gap-3 md:max-w-lg">
          <Stat label="Unpublished (outbox)" value={feed.stats.pending} />
          <Stat label="Retrying deliveries" value={feed.stats.retrying} tone={feed.stats.retrying ? "warn" : undefined} />
          <Stat label="Dead-lettered" value={feed.stats.dead} tone={feed.stats.dead ? "bad" : undefined} />
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-xs text-danger">Could not refresh: {error}</p>}
      {trace && <p className="mt-4 text-xs">Event chain for <code className="rounded bg-white px-1.5 py-0.5 font-mono">{trace}</code>, oldest first.</p>}

      <div className="mt-4 overflow-x-auto rounded-card border border-line bg-white shadow-card">
        <table className="w-full min-w-[960px] text-left text-xs">
          <thead className="border-b border-line bg-sky-tint text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2.5">Occurred</th>
              <th className="px-3 py-2.5">Type</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5">Order</th>
              <th className="px-3 py-2.5">Correlation</th>
              <th className="px-3 py-2.5">Published</th>
              <th className="px-3 py-2.5">Deliveries (attempts / last error)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {!feed && <tr><td colSpan={7} className="px-3 py-8 text-center text-muted">Loading…</td></tr>}
            {feed?.events.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-muted">No events yet.</td></tr>}
            {feed?.events.map((e) => (
              <tr key={e.id} className="align-top">
                <td className="whitespace-nowrap px-3 py-2.5 font-mono">{time(e.occurredAt)}</td>
                <td className="px-3 py-2.5"><span className="font-medium text-ink">{e.type}</span> <span className="text-muted">v{e.version}</span></td>
                <td className="px-3 py-2.5"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusCls[e.status] ?? ""}`}>{e.status}</span>{e.status === "pending" && e.publishAttempts > 0 && <span className="ml-1 text-muted">×{e.publishAttempts}</span>}</td>
                <td className="px-3 py-2.5 font-mono text-[11px]" title={e.orderId}>{e.orderId.slice(0, 8)}…</td>
                <td className="px-3 py-2.5">
                  <button type="button" onClick={() => { setTrace(e.correlationId); setInput(e.correlationId); }} className="font-mono text-[11px] text-periwinkle underline" title="Trace this chain">
                    {e.correlationId.slice(0, 8)}…
                  </button>
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 font-mono">{time(e.publishedAt)}</td>
                <td className="px-3 py-2.5">
                  {e.deliveries.length === 0 ? <span className="text-muted">no subscribers</span> : (
                    <ul className="space-y-1">
                      {e.deliveries.map((d) => (
                        <li key={d.consumer} className="flex flex-wrap items-center gap-2">
                          <span className="w-24 font-medium text-ink">{d.consumer}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusCls[d.status === "queued" ? "pending" : d.status] ?? ""}`}>{d.status}</span>
                          <span className="text-muted">×{d.attempts}</span>
                          {d.lastError && <span className="max-w-xs truncate text-danger" title={d.lastError}>{d.lastError}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "warn" | "bad" }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-3">
      <p className="text-[10px] uppercase tracking-wide text-muted">{label}</p>
      <p className={`mt-1 text-xl font-semibold ${tone === "bad" ? "text-danger" : tone === "warn" ? "text-warning" : "text-ink"}`}>{value}</p>
    </div>
  );
}
