"use client";

import Link from "next/link";
import { useCart } from "../_lib/cart";
import { CartIcon } from "./icons";

export function CartLink() {
  const count = useCart().reduce((n, i) => n + i.quantity, 0);
  return (
    <Link href="/cart" className="relative grid h-8 w-8 place-items-center rounded-full text-ink hover:bg-brand-soft" aria-label={`Cart, ${count} items`}>
      <CartIcon />
      {count > 0 && (
        <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] font-semibold text-white">{count}</span>
      )}
    </Link>
  );
}
