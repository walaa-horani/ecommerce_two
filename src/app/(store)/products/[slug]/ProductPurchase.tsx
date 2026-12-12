"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AddToCartButton } from "../../../_components/AddToCartButton";

type Flavor = { slug: string; flavor: string; color: string };

/** Flavour select + quantity stepper + add to cart (client island). */
export function ProductPurchase({ sku, current, flavors }: { sku: string; current: string; flavors: Flavor[] }) {
  const router = useRouter();
  const [qty, setQty] = useState(1);
  const active = flavors.find((f) => f.slug === current);
  return (
    <div className="mt-5 space-y-5">
      <div>
        <label htmlFor="flavor" className="text-xs font-semibold text-ink">Choose Flavors</label>
        <div className="relative mt-2">
          <span className="pointer-events-none absolute left-3 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full" style={{ background: active?.color }} />
          <select id="flavor" value={current} onChange={(e) => router.push(`/products/${e.target.value}`)}
            className="h-10 w-full appearance-none rounded-lg border border-line bg-white pl-8 pr-8 text-xs text-ink">
            {flavors.map((f) => <option key={f.slug} value={f.slug}>{f.flavor}</option>)}
          </select>
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs">▾</span>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <div className="flex h-11 items-center rounded-full border border-line">
          <button type="button" aria-label="Decrease quantity" onClick={() => setQty((q) => Math.max(1, q - 1))} className="h-11 w-10 text-lg text-ink">−</button>
          <span className="w-8 text-center text-sm font-medium text-ink" aria-live="polite">{String(qty).padStart(2, "0")}</span>
          <button type="button" aria-label="Increase quantity" onClick={() => setQty((q) => Math.min(10, q + 1))} className="h-11 w-10 text-lg text-ink">+</button>
        </div>
        <div className="flex-1 [&>button]:w-full">
          <AddToCartButton sku={sku} quantity={qty} size="lg" />
        </div>
      </div>
    </div>
  );
}
