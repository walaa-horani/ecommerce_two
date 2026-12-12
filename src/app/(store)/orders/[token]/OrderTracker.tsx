"use client";

import { useEffect, useState } from "react";
import type { OrderTracking } from "@/modules/orders";
import { CheckIcon, CloseIcon } from "../../../_components/icons";

const steps = [
  { status: "PENDING", label: "Order placed", hint: "We received your order." },
  { status: "STOCK_RESERVED", label: "Stock reserved", hint: "Your gummies are set aside." },
  { status: "PAID", label: "Payment captured", hint: "Payment went through." },
  { status: "CONFIRMED", label: "Confirmed", hint: "All done. A confirmation email is on its way." },
] as const;

const terminal = new Set(["CONFIRMED", "FAILED", "CANCELLED"]);
const fmt = (minor: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(minor / 100);

function failureCopy(o: OrderTracking): { title: string; text: string } | null {
  if (o.status === "FAILED") return { title: "Order could not be completed", text: "One of the items sold out before we could reserve it. You have not been charged." };
  if (o.status === "CANCELLED") return { title: "Order cancelled", text: "Your payment did not go through, so we cancelled the order and released the items. You have not been charged." };
  return null;
}

/** Live status timeline. Polls the owner-scoped API until a terminal state. */
export function OrderTracker({ initial }: { initial: OrderTracking }) {
  const [order, setOrder] = useState(initial);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (terminal.has(order.status)) return;
    const t = setInterval(async () => {
      try {
        const res = await fetch(`/api/orders/${order.trackingToken}`, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        setOrder((await res.json()) as OrderTracking);
        setStale(false);
      } catch {
        setStale(true);
      }
    }, 2000);
    return () => clearInterval(t);
  }, [order.status, order.trackingToken]);

  const reached = new Map(order.history.map((h) => [h.status, h.at]));
  const failure = failureCopy(order);
  const done = terminal.has(order.status);

  return (
    <div className="grid gap-8 md:grid-cols-[1fr_320px]">
      <section className="rounded-card border border-line p-6 shadow-card">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Order status</h2>
          {!done && <span className="inline-flex items-center gap-2 text-[11px] text-muted"><span className="h-2 w-2 animate-pulse rounded-full bg-brand" />Updating live</span>}
        </div>
        {failure && (
          <div role="status" className="mt-4 rounded-2xl bg-brand-soft p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-danger"><CloseIcon width={16} height={16} />{failure.title}</p>
            <p className="mt-1 text-xs">{failure.text}</p>
          </div>
        )}
        <ol className="mt-6 space-y-0">
          {steps.map((s, i) => {
            const at = reached.get(s.status);
            const isCurrent = order.status === s.status && !done;
            const state = at ? "done" : isCurrent ? "current" : "todo";
            return (
              <li key={s.status} className="relative flex gap-4 pb-6 last:pb-0">
                {i < steps.length - 1 && <span aria-hidden className={`absolute left-[15px] top-8 h-[calc(100%-2rem)] w-0.5 ${at && reached.has(steps[i + 1]!.status) ? "bg-brand" : "bg-line"}`} />}
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-semibold ${state === "done" ? "bg-brand text-white" : "bg-line text-muted"}`}>
                  {state === "done" ? <CheckIcon width={14} height={14} /> : i + 1}
                </span>
                <div>
                  <p className={`text-sm font-medium ${state === "todo" ? "text-muted" : "text-ink"}`}>{s.label}</p>
                  <p className="text-[11px] text-muted">{at ? new Date(at).toLocaleString() : s.hint}</p>
                </div>
              </li>
            );
          })}
        </ol>
        {stale && <p className="mt-4 text-[11px] text-warning">Connection lost, retrying…</p>}
      </section>

      <aside className="h-fit rounded-card border border-line p-5 shadow-card">
        <h2 className="text-base font-semibold">Order Summary</h2>
        <ul className="mt-3 space-y-2 text-xs">
          {order.lines.map((l) => (
            <li key={l.sku} className="flex justify-between gap-2">
              <span>{l.name} <span className="text-muted">×{l.quantity}</span></span>
              <span className="font-medium text-ink">{fmt(l.lineTotalMinor, order.currency)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex justify-between border-t border-line pt-3 text-sm">
          <span>Total</span>
          <span className="font-bold text-ink">{fmt(order.totalMinor, order.currency)}</span>
        </div>
        <p className="mt-2 text-[11px] text-muted">Placed {new Date(order.createdAt).toLocaleString()}</p>
      </aside>
    </div>
  );
}
