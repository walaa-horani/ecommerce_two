"use client";

import { useState } from "react";
import { cart } from "../_lib/cart";
import { CartIcon, CheckIcon } from "./icons";

export function AddToCartButton({ sku, quantity = 1, size = "sm", label = "Add to Cart" }: { sku: string; quantity?: number; size?: "sm" | "lg"; label?: string }) {
  const [added, setAdded] = useState(false);
  const cls =
    size === "lg"
      ? "h-11 px-8 text-sm tracking-wide uppercase"
      : "h-7 px-3.5 text-[11px]";
  return (
    <button
      type="button"
      onClick={() => {
        cart.add(sku, quantity);
        setAdded(true);
        setTimeout(() => setAdded(false), 1200);
      }}
      className={`inline-flex items-center justify-center gap-1.5 rounded-full bg-brand font-medium text-white shadow-soft transition hover:bg-brand-dark ${cls}`}
    >
      {added ? "Added" : label}
      {added ? <CheckIcon width={14} height={14} /> : <CartIcon width={14} height={14} />}
    </button>
  );
}
