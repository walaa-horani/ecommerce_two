import Link from "next/link";
import type { Product } from "@/modules/catalog";
import { AddToCartButton } from "./AddToCartButton";
import { Money } from "./Money";
import { ProductJar } from "./ProductJar";

/** Card from the prototype grid: tinted tile, centred name, bold price, pill button. */
export function ProductCard({ product }: { product: Product }) {
  return (
    <article className="flex flex-col items-center rounded-card border border-line bg-white p-3 pb-4 text-center shadow-card">
      <Link href={`/products/${product.slug}`} className="grid w-full place-items-center rounded-2xl bg-brand-tint py-4">
        <ProductJar color={product.color} label={product.name} size={132} />
      </Link>
      <h3 className="mt-3 text-[13px] font-medium text-ink">
        <Link href={`/products/${product.slug}`} className="hover:text-brand">{product.name}</Link>
      </h3>
      <Money minor={product.priceMinor} currency={product.currency} className="mt-0.5 text-[15px] font-bold text-ink" />
      <div className="mt-2.5">
        <AddToCartButton sku={product.sku} />
      </div>
    </article>
  );
}
