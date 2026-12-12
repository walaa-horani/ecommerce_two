import { cacheLife, cacheTag } from "next/cache";
import { getFeaturedProducts, getProductBySlug, listProducts, type CatalogQuery } from "@/modules/catalog";

/** Cached catalog reads (public, identical for every visitor). */
export async function cachedProducts(query: CatalogQuery) {
  "use cache";
  cacheLife("minutes");
  cacheTag("catalog");
  return listProducts(query);
}

export async function cachedProduct(slug: string) {
  "use cache";
  cacheLife("minutes");
  cacheTag("catalog", `product:${slug}`);
  return getProductBySlug(slug);
}

export async function cachedFeatured(excludeSlug: string | null = null, take = 4) {
  "use cache";
  cacheLife("minutes");
  cacheTag("catalog");
  return getFeaturedProducts(excludeSlug, take);
}
