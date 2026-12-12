import { db } from "@/shared/db/prisma";

const productSelect = {
  slug: true,
  sku: true,
  name: true,
  flavor: true,
  tagline: true,
  description: true,
  priceMinor: true,
  compareAtMinor: true,
  currency: true,
  color: true,
  rating: true,
  reviewCount: true,
} as const;

export type ProductRow = {
  slug: string;
  sku: string;
  name: string;
  flavor: string;
  tagline: string;
  description: string;
  priceMinor: number;
  compareAtMinor: number | null;
  currency: string;
  color: string;
  rating: number;
  reviewCount: number;
};

export type ProductSort = "popularity" | "price-asc" | "price-desc" | "name";

export async function findProducts(q: { search?: string; sort: ProductSort; skip: number; take: number }): Promise<{ rows: ProductRow[]; total: number }> {
  const where = {
    active: true,
    ...(q.search ? { name: { contains: q.search, mode: "insensitive" as const } } : {}),
  };
  const orderBy =
    q.sort === "price-asc" ? { priceMinor: "asc" as const }
    : q.sort === "price-desc" ? { priceMinor: "desc" as const }
    : q.sort === "name" ? { name: "asc" as const }
    : { reviewCount: "desc" as const };
  const [rows, total] = await Promise.all([
    db().product.findMany({ where, orderBy: [orderBy, { slug: "asc" }], skip: q.skip, take: q.take, select: productSelect }),
    db().product.count({ where }),
  ]);
  return { rows, total };
}

export async function findBySlug(slug: string): Promise<ProductRow | null> {
  return db().product.findFirst({ where: { slug, active: true }, select: productSelect });
}

export async function findActiveBySkus(skus: string[]): Promise<ProductRow[]> {
  return db().product.findMany({ where: { sku: { in: skus }, active: true }, select: productSelect });
}

export async function findOthers(excludeSlug: string | null, take: number): Promise<ProductRow[]> {
  return db().product.findMany({
    where: { active: true, ...(excludeSlug ? { slug: { not: excludeSlug } } : {}) },
    orderBy: [{ reviewCount: "desc" }, { slug: "asc" }],
    take,
    select: productSelect,
  });
}
