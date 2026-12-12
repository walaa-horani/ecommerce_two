import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listOrdersForSession, type OrderStatus } from "@/modules/orders";
import { getGuestSessionId } from "@/shared/auth/session";
import { formatMoney } from "@/shared/money";
import { Breadcrumb } from "../../_components/Breadcrumb";

export const metadata: Metadata = { title: "My orders", robots: { index: false } };

const badge: Record<OrderStatus, { label: string; cls: string }> = {
  PENDING: { label: "Processing", cls: "bg-sky-soft text-periwinkle" },
  STOCK_RESERVED: { label: "Processing", cls: "bg-sky-soft text-periwinkle" },
  PAID: { label: "Paid", cls: "bg-sky-soft text-periwinkle" },
  CONFIRMED: { label: "Confirmed", cls: "bg-[#e5f6ee] text-success" },
  FAILED: { label: "Failed", cls: "bg-brand-soft text-danger" },
  CANCELLED: { label: "Cancelled", cls: "bg-brand-soft text-danger" },
};

async function OrderList() {
  const orders = await listOrdersForSession(await getGuestSessionId());
  if (orders.length === 0) {
    return (
      <div className="rounded-card bg-brand-tint p-10 text-center">
        <p className="text-sm text-ink">No orders from this browser yet.</p>
        <Link href="/catalogue" className="mt-4 inline-flex h-9 items-center rounded-full bg-brand px-6 text-xs font-medium text-white">Shop Now</Link>
      </div>
    );
  }
  return (
    <ul className="divide-y divide-line rounded-card border border-line shadow-card">
      {orders.map((o) => (
        <li key={o.trackingToken}>
          <Link href={`/orders/${o.trackingToken}`} className="flex items-center justify-between gap-4 p-4 hover:bg-brand-tint">
            <div>
              <p className="text-sm font-medium text-ink">{o.title}</p>
              <p className="text-[11px] text-muted">{o.itemCount} item(s) · {new Date(o.createdAt).toLocaleDateString()}</p>
            </div>
            <div className="flex items-center gap-3">
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${badge[o.status].cls}`}>{badge[o.status].label}</span>
              <span className="text-sm font-bold text-ink">{formatMoney(o.totalMinor, o.currency)}</span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function OrdersPage() {
  return (
    <div className="mx-auto max-w-3xl px-5 py-6">
      <Breadcrumb current="My Orders" />
      <h1 className="mt-4 text-2xl font-semibold">My orders</h1>
      <p className="mt-1 text-xs text-muted">Orders placed from this browser. Only you can see them.</p>
      <div className="mt-6">
        <Suspense fallback={<div className="h-40 animate-pulse rounded-card bg-sky-tint" aria-busy />}>
          <OrderList />
        </Suspense>
      </div>
    </div>
  );
}
