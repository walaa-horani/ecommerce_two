/**
 * Dev/demo seed. Tooling, not app code: it writes catalog + inventory rows
 * directly. Prices are integer minor units. Idempotent (upserts).
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

const description =
  "Snooze gummies combine melatonin, magnesium and L-theanine to help you fall asleep faster and wake up refreshed. Vegan, gluten free, no artificial colours.";

const products = [
  { slug: "blueberry-fantasy", sku: "SNZ-BLU-60", name: "Blueberry Fantasy Gummies", flavor: "Blueberry Fantasy", color: "#6E8FE8", priceMinor: 2999, compareAtMinor: 3500, reviewCount: 1000, stock: 25 },
  { slug: "strawberry-dreams", sku: "SNZ-STR-60", name: "Strawberry Dreams Gummies", flavor: "Strawberry Dreams", color: "#E8558F", priceMinor: 7500, compareAtMinor: null, reviewCount: 860, stock: 40 },
  { slug: "grape-lullaby", sku: "SNZ-GRP-60", name: "Grape Lullaby Gummies", flavor: "Grape Lullaby", color: "#9A5BD6", priceMinor: 7500, compareAtMinor: null, reviewCount: 640, stock: 40 },
  { slug: "peachy-sweety", sku: "SNZ-PCH-60", name: "Peachy Sweety Gummies", flavor: "Peachy Sweety", color: "#F07A6A", priceMinor: 7500, compareAtMinor: null, reviewCount: 510, stock: 40 },
  { slug: "orange-lullaby", sku: "SNZ-ORG-60", name: "Orange Lullaby Gummies", flavor: "Orange Lullaby", color: "#F0A24A", priceMinor: 7500, compareAtMinor: null, reviewCount: 320, stock: 40 },
  // Exactly one unit: use it to watch two concurrent checkouts produce one winner.
  { slug: "minty-moonlight", sku: "SNZ-MNT-60", name: "Minty Moonlight Gummies", flavor: "Minty Moonlight", color: "#3FB57A", priceMinor: 7500, compareAtMinor: null, reviewCount: 120, stock: 1 },
];

async function main(): Promise<void> {
  for (const p of products) {
    const { stock, ...product } = p;
    await prisma.product.upsert({
      where: { sku: product.sku },
      create: { ...product, tagline: "Delicious gummies that make sleep a delight.", description, currency: "USD" },
      update: { ...product },
    });
    await prisma.stockLevel.upsert({ where: { sku: product.sku }, create: { sku: product.sku, available: stock }, update: {} });
  }
  console.log(`Seeded ${products.length} products.`);
}

main()
  .catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
