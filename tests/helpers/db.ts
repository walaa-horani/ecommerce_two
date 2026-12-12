import { db } from "@/shared/db/prisma";

export const hasDb = Boolean(process.env.DATABASE_URL);

const TABLES = [
  '"events"."deliveries"', '"events"."outbox"',
  '"catalog"."Product"',
  '"inventory"."Reservation"', '"inventory"."StockLevel"', '"inventory"."processed_events"',
  '"orders"."OrderStatusChange"', '"orders"."OrderLine"', '"orders"."Order"', '"orders"."processed_events"',
  '"payments"."Payment"', '"payments"."processed_events"',
  '"notifications"."Notification"', '"notifications"."Contact"', '"notifications"."processed_events"',
];

export async function resetDb(): Promise<void> {
  await db().$executeRawUnsafe(`TRUNCATE ${TABLES.join(", ")} CASCADE`);
}

export async function seedProduct(p: { sku: string; priceMinor: number; stock: number; slug?: string }): Promise<void> {
  await db().product.create({
    data: {
      sku: p.sku,
      slug: p.slug ?? p.sku.toLowerCase(),
      name: `Test ${p.sku}`,
      flavor: "Test",
      tagline: "t",
      description: "d",
      priceMinor: p.priceMinor,
      currency: "USD",
      color: "#e8458b",
    },
  });
  await db().stockLevel.create({ data: { sku: p.sku, available: p.stock } });
}
