import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getProductsBySkus } from "@/modules/catalog";
import { jsonError, readJson } from "../../../_lib/http";

const schema = z.object({
  items: z.array(z.object({ sku: z.string().min(1).max(64), quantity: z.number().int().min(1).max(10) })).max(20),
});

/** Display-only cart pricing. Checkout re-prices independently on the server. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return jsonError(400, "Invalid cart");
  const products = await getProductsBySkus(parsed.data.items.map((i) => i.sku));
  const bySku = new Map(products.map((p) => [p.sku, p]));
  const lines = parsed.data.items.flatMap((i) => {
    const p = bySku.get(i.sku);
    return p
      ? [{ sku: p.sku, slug: p.slug, name: p.name, color: p.color, quantity: i.quantity, unitPriceMinor: p.priceMinor, lineTotalMinor: p.priceMinor * i.quantity }]
      : [];
  });
  return NextResponse.json(
    {
      currency: products[0]?.currency ?? "USD",
      lines,
      subtotalMinor: lines.reduce((s, l) => s + l.lineTotalMinor, 0),
      unavailable: parsed.data.items.filter((i) => !bySku.has(i.sku)).map((i) => i.sku),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
