import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getOrderForOwner } from "@/modules/orders";
import { getGuestSessionId } from "@/shared/auth/session";
import { Breadcrumb } from "../../../_components/Breadcrumb";
import { OrderTracker } from "./OrderTracker";

export const metadata: Metadata = { title: "Track your order", robots: { index: false } };

async function Tracking({ params }: { params: PageProps<"/orders/[token]">["params"] }) {
  const { token } = await params;
  // Owner check on the server: token AND session must match, else a plain 404.
  const order = await getOrderForOwner(token, await getGuestSessionId());
  if (!order) notFound();
  return <OrderTracker initial={order} />;
}

export default function OrderPage({ params }: PageProps<"/orders/[token]">) {
  return (
    <div className="mx-auto max-w-6xl px-5 py-6">
      <Breadcrumb current="Order Tracking" />
      <h1 className="mt-4 text-2xl font-semibold">Track your order</h1>
      <div className="mt-6">
        <Suspense fallback={<div className="h-80 animate-pulse rounded-card bg-sky-tint" aria-busy />}>
          <Tracking params={params} />
        </Suspense>
      </div>
    </div>
  );
}
