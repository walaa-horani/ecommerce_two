"use client";

import { useSyncExternalStore } from "react";

/**
 * Client cart: only sku + quantity live in the browser. Prices are always
 * fetched from / recomputed by the server.
 */
export type CartItem = { sku: string; quantity: number };

const KEY = "snooze.cart.v1";
const MAX_QTY = 10;
const listeners = new Set<() => void>();
let cached: CartItem[] | null = null;
const EMPTY: CartItem[] = [];

function read(): CartItem[] {
  if (cached) return cached;
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    cached = Array.isArray(raw)
      ? raw.filter(
          (x): x is CartItem =>
            typeof x === "object" && x !== null && typeof (x as CartItem).sku === "string" && Number.isInteger((x as CartItem).quantity),
        )
      : [];
  } catch {
    cached = [];
  }
  return cached;
}

function write(items: CartItem[]): void {
  cached = items.filter((i) => i.quantity > 0).map((i) => ({ sku: i.sku, quantity: Math.min(i.quantity, MAX_QTY) }));
  window.localStorage.setItem(KEY, JSON.stringify(cached));
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cached = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useCart(): CartItem[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export const cart = {
  add(sku: string, quantity = 1) {
    const items = [...read()];
    const existing = items.find((i) => i.sku === sku);
    if (existing) existing.quantity += quantity;
    else items.push({ sku, quantity });
    write(items.map((i) => ({ ...i })));
  },
  setQuantity(sku: string, quantity: number) {
    write(read().map((i) => (i.sku === sku ? { ...i, quantity } : i)));
  },
  remove(sku: string) {
    write(read().filter((i) => i.sku !== sku));
  },
  clear() {
    write([]);
  },
};
