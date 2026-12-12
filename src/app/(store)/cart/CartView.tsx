"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { HeartIcon, TrashIcon } from "../../_components/icons";
import { ProductJar } from "../../_components/ProductJar";
import { cart, useCart } from "../../_lib/cart";

type QuoteLine = { sku: string; name: string; color: string; slug: string; unitPriceMinor: number; quantity: number; lineTotalMinor: number };
type Quote = { currency: string; lines: QuoteLine[]; subtotalMinor: number; unavailable: string[] };

const fmt = (minor: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(minor / 100);

function checkoutKeyFor(cartKey: string): string {
  // One idempotency key per cart content, kept across reloads in this tab:
  // double clicks, retries and reload+retry all reuse it.
  const storageKey = `snooze.checkout.${cartKey}`;
  let key = window.sessionStorage.getItem(storageKey);
  if (!key) {
    key = crypto.randomUUID();
    window.sessionStorage.setItem(storageKey, key);
  }
  return key;
}

export function CartView() {
  const items = useCart();
  const router = useRouter();
  const cartKey = useMemo(() => JSON.stringify(items), [items]);
  const [quoted, setQuoted] = useState<{ key: string; quote: Quote | null } | null>(null);
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const quote = quoted?.key === cartKey ? quoted.quote : quoted?.quote ?? null;
  const loading = items.length > 0 && quoted?.key !== cartKey;

  useEffect(() => {
    if (items.length === 0) return;
    const ctrl = new AbortController();
    fetch("/api/cart/quote", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ items }),
      signal: ctrl.signal,
    })
      .then(async (r) => (r.ok ? ((await r.json()) as Quote) : null))
      .then((q) => setQuoted({ key: cartKey, quote: q }))
      .catch(() => undefined);
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cartKey captures items
  }, [cartKey]);

  async function checkout(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    const idempotencyKey = checkoutKeyFor(cartKey);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items, email, idempotencyKey }),
      });
      const body = (await res.json().catch(() => ({}))) as { trackingToken?: string; error?: string };
      if (!res.ok || !body.trackingToken) {
        setError(body.error ?? "Checkout failed. Please try again.");
        setSubmitting(false);
        return;
      }
      window.sessionStorage.removeItem(`snooze.checkout.${cartKey}`);
      cart.clear();
      router.push(`/orders/${body.trackingToken}`);
    } catch {
      setError("Network error. Retrying is safe: the order will not be placed twice.");
      setSubmitting(false);
    }
  }

  if (!loading && items.length === 0) {
    return (
      <div className="mt-10 rounded-card bg-brand-tint p-10 text-center">
        <p className="text-sm text-ink">Your product list is empty.</p>
        <Link href="/catalogue" className="mt-4 inline-flex h-9 items-center rounded-full bg-brand px-6 text-xs font-medium text-white">Shop Now</Link>
      </div>
    );
  }

  return (
    <div className="mt-6 grid gap-8 md:grid-cols-[1fr_320px]">
      <ul className="divide-y divide-line" aria-busy={loading}>
        {loading && !quote
          ? Array.from({ length: Math.max(items.length, 1) }, (_, i) => <li key={i} className="my-3 h-24 animate-pulse rounded-2xl bg-brand-tint" />)
          : quote?.lines.map((l) => (
              <li key={l.sku} className="flex items-center gap-4 py-4">
                <Link href={`/products/${l.slug}`} className="grid h-24 w-24 shrink-0 place-items-center rounded-2xl bg-brand-tint">
                  <ProductJar color={l.color} label={l.name} size={80} />
                </Link>
                <div className="flex-1">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-sm font-semibold text-ink">{l.name}</p>
                      <p className="text-[11px] text-muted">Gummies · {fmt(l.unitPriceMinor, quote.currency)} each</p>
                    </div>
                    <div className="flex gap-2 text-muted">
                      <HeartIcon width={16} height={16} />
                      <button type="button" aria-label={`Remove ${l.name}`} onClick={() => cart.remove(l.sku)} className="hover:text-danger"><TrashIcon width={16} height={16} /></button>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <div className="flex h-8 items-center rounded-full border border-line text-sm">
                      <button type="button" aria-label="Decrease" onClick={() => cart.setQuantity(l.sku, l.quantity - 1)} className="h-8 w-8">−</button>
                      <span className="w-6 text-center text-xs font-medium">{l.quantity}</span>
                      <button type="button" aria-label="Increase" onClick={() => cart.setQuantity(l.sku, l.quantity + 1)} disabled={l.quantity >= 10} className="h-8 w-8 disabled:opacity-40">+</button>
                    </div>
                    <span className="text-sm font-bold text-ink">{fmt(l.lineTotalMinor, quote.currency)}</span>
                  </div>
                </div>
              </li>
            ))}
        {quote && quote.unavailable.length > 0 && (
          <li className="py-3 text-xs text-danger">
            Some items are no longer available and will be removed.{" "}
            <button type="button" className="underline" onClick={() => quote.unavailable.forEach((s) => cart.remove(s))}>Remove now</button>
          </li>
        )}
      </ul>

      <aside className="h-fit rounded-card border border-line p-5 shadow-card">
        <h2 className="text-base font-semibold">Order Summary</h2>
        {quote && (
          <ul className="mt-3 space-y-2 text-xs">
            {quote.lines.map((l) => (
              <li key={l.sku} className="flex justify-between gap-2">
                <span>{l.name} <span className="text-muted">×{l.quantity}</span></span>
                <span className="font-medium text-ink">{fmt(l.lineTotalMinor, quote.currency)}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4">
          <label htmlFor="discount" className="text-xs font-semibold text-ink">Discount Code</label>
          <div className="mt-2 flex gap-2">
            <input id="discount" disabled placeholder="Add discount code" className="h-9 flex-1 rounded-full border border-line px-3 text-xs disabled:bg-sky-tint" />
            <button type="button" disabled className="h-9 rounded-full bg-brand px-4 text-xs font-medium text-white opacity-50">Apply</button>
          </div>
          <p className="mt-1 text-[10px] text-muted">Discount codes are coming soon.</p>
        </div>
        <div className="mt-4 flex justify-between border-t border-line pt-3 text-sm">
          <span>Subtotal</span>
          <span className="font-bold text-ink">{quote ? fmt(quote.subtotalMinor, quote.currency) : "—"}</span>
        </div>
        <p className="mt-1 text-[10px] text-muted">Final total is calculated securely on our server.</p>

        <form onSubmit={checkout} className="mt-4 space-y-3">
          <label htmlFor="email" className="block text-xs font-semibold text-ink">Email for order updates</label>
          <input id="email" type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email"
            placeholder="you@example.com" className="h-10 w-full rounded-full border border-line px-4 text-xs" />
          {error && <p role="alert" className="text-xs text-danger">{error}</p>}
          <button type="submit" disabled={submitting || loading || !quote || quote.lines.length === 0}
            className="h-11 w-full rounded-full bg-brand text-sm font-medium text-white shadow-soft hover:bg-brand-dark disabled:opacity-60">
            {submitting ? "Placing order…" : "Place Order"}
          </button>
        </form>
        <p className="mt-3 text-center text-[11px] text-muted">New customer? Sign up to get better offer</p>
      </aside>
    </div>
  );
}
