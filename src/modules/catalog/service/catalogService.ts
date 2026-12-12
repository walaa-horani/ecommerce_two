import { z } from "zod";
import * as repo from "../repository/productRepository";
import type { ProductRow, ProductSort } from "../repository/productRepository";

export type Product = ProductRow;
export type { ProductSort };

export const PAGE_SIZE = 6;

export const catalogQuerySchema = z.object({
  q: z.string().trim().max(60).optional().catch(undefined),
  sort: z.enum(["popularity", "price-asc", "price-desc", "name"]).catch("popularity"),
  page: z.coerce.number().int().min(1).max(1000).catch(1),
});
export type CatalogQuery = z.infer<typeof catalogQuerySchema>;

export async function listProducts(query: CatalogQuery): Promise<{ products: Product[]; total: number; page: number; pages: number }> {
  const { rows, total } = await repo.findProducts({
    search: query.q || undefined,
    sort: query.sort,
    skip: (query.page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });
  return { products: rows, total, page: query.page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export const getProductBySlug = (slug: string) => repo.findBySlug(slug);
export const getFeaturedProducts = (excludeSlug: string | null = null, take = 4) => repo.findOthers(excludeSlug, take);

/** Read-only lookup for the cart page (display only; checkout re-prices). */
export const getProductsBySkus = (skus: string[]) => repo.findActiveBySkus([...new Set(skus)].slice(0, 50));

export class CatalogError extends Error {
  constructor(public readonly code: "unknown_sku" | "mixed_currency" | "total_too_large", message: string) {
    super(message);
    this.name = "CatalogError";
  }
}

export type PricedLine = { sku: string; name: string; quantity: number; unitPriceMinor: number; lineTotalMinor: number };
export type PricedCart = { currency: string; lines: PricedLine[]; subtotalMinor: number };

const MAX_TOTAL_MINOR = 100_000_000; // $1,000,000 hard ceiling

/**
 * Server-side pricing. The client sends only sku + quantity; every price and
 * total is recomputed here from the database, in integer minor units.
 */
export async function priceItems(items: { sku: string; quantity: number }[]): Promise<PricedCart> {
  const merged = new Map<string, number>();
  for (const it of items) merged.set(it.sku, (merged.get(it.sku) ?? 0) + it.quantity);

  const products = await repo.findActiveBySkus([...merged.keys()]);
  const bySku = new Map(products.map((p) => [p.sku, p]));

  const lines: PricedLine[] = [];
  for (const [sku, quantity] of merged) {
    const p = bySku.get(sku);
    if (!p) throw new CatalogError("unknown_sku", `Product ${sku} is not available`);
    lines.push({ sku, name: p.name, quantity, unitPriceMinor: p.priceMinor, lineTotalMinor: p.priceMinor * quantity });
  }
  const currencies = new Set(products.map((p) => p.currency));
  if (currencies.size !== 1) throw new CatalogError("mixed_currency", "Cart mixes currencies");
  const subtotalMinor = lines.reduce((sum, l) => sum + l.lineTotalMinor, 0);
  if (!Number.isSafeInteger(subtotalMinor) || subtotalMinor > MAX_TOTAL_MINOR) {
    throw new CatalogError("total_too_large", "Order total is too large");
  }
  return { currency: [...currencies][0]!, lines, subtotalMinor };
}
