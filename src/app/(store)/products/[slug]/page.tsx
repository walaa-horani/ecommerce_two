import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { Product } from "@/modules/catalog";
import { Money } from "../../../_components/Money";
import { ProductJar } from "../../../_components/ProductJar";
import { StarIcon } from "../../../_components/icons";
import { cachedFeatured, cachedProduct } from "../../../_lib/catalog";
import { ProductPurchase } from "./ProductPurchase";
import Link from "next/link";

const specs = [
  ["Supplement", "Gummies"],
  ["Net wt.", "11.1 FL OZ (240 ML)"],
  ["Calories", "140"],
  ["Bitterness", "15"],
] as const;

function Accordion({ title, children, open = false }: { title: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group border-b border-line py-3">
      <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold text-ink">
        {title}
        <span className="text-base text-muted group-open:hidden">+</span>
        <span className="hidden text-base text-muted group-open:inline">−</span>
      </summary>
      <div className="mt-2 text-xs leading-relaxed">{children}</div>
    </details>
  );
}

function RelatedCard({ p }: { p: Product }) {
  return (
    <Link href={`/products/${p.slug}`} className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3 shadow-card hover:border-brand/40">
      <span className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-brand-tint"><ProductJar color={p.color} label={p.name} size={56} /></span>
      <span>
        <span className="block text-xs font-semibold text-ink">{p.name}</span>
        <span className="block text-[11px] text-muted">Elevate your sleep with every gummy.</span>
        <span className="mt-1 inline-block rounded-full bg-brand px-2.5 py-0.5 text-[10px] font-medium text-white">Get Button</span>
      </span>
    </Link>
  );
}

async function ProductDetail({ params }: { params: PageProps<"/products/[slug]">["params"] }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) notFound();
  const [product, others] = await Promise.all([cachedProduct(slug), cachedFeatured(slug, 8)]);
  if (!product) notFound();
  const flavors = [product, ...others].map((p) => ({ slug: p.slug, flavor: p.flavor, color: p.color }));
  const reviews = product.reviewCount >= 1000 ? `${Math.floor(product.reviewCount / 1000)}K` : String(product.reviewCount);

  return (
    <>
      <div className="grid gap-10 md:grid-cols-2">
        <div>
          <div className="grid aspect-square place-items-center rounded-card bg-sky-soft">
            <ProductJar color={product.color} label={product.name} size={300} />
          </div>
          <div className="mt-4 grid grid-cols-3 gap-4">
            {[others[0], product, others[1]].filter((p): p is Product => Boolean(p)).map((p, i) => (
              <div key={`${p.sku}-${i}`} className={`grid aspect-square place-items-center rounded-2xl bg-sky-tint ${p.sku === product.sku ? "ring-2 ring-periwinkle" : ""}`}>
                <ProductJar color={p.color} label={p.name} size={90} />
              </div>
            ))}
          </div>
        </div>

        <div>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">{product.name}</h1>
          <p className="mt-2 text-xs">{product.tagline}</p>
          <div className="mt-4 flex items-center gap-3">
            <Money minor={product.priceMinor} currency={product.currency} className="text-lg font-bold text-ink" />
            {product.compareAtMinor && <Money minor={product.compareAtMinor} currency={product.currency} className="text-xs text-muted line-through" />}
            <span className="ml-2 flex items-center gap-0.5 text-[#f6b93b]" aria-label={`${product.rating} out of 5 stars`}>
              {Array.from({ length: 5 }, (_, i) => <StarIcon key={i} className={i < product.rating ? "" : "opacity-30"} />)}
            </span>
            <span className="text-xs text-muted">({reviews} Reviews)</span>
          </div>

          <ProductPurchase sku={product.sku} current={product.slug} flavors={flavors} />

          <dl className="mt-6 grid grid-cols-2 border-y border-line text-[11px]">
            {specs.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2 border-b border-line px-1 py-2.5 last:border-b-0 [&:nth-last-child(2)]:border-b-0">
                <dt className="uppercase text-muted">{k}</dt>
                <dd className="font-medium text-ink">{v}</dd>
              </div>
            ))}
          </dl>

          <div className="mt-4">
            <Accordion title="Overview" open>{product.description}</Accordion>
            <Accordion title="Non-Toxic Materials">Free from artificial colours, gelatin and common allergens. Third-party tested.</Accordion>
            <Accordion title="Care & Cleaning">Store in a cool, dry place. Keep the lid closed and out of reach of children.</Accordion>
          </div>
        </div>
      </div>

      {others.length > 0 && (
        <section className="mt-14">
          <h2 className="text-xl font-semibold">You may also like</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {others.slice(0, 3).map((p) => <RelatedCard key={p.sku} p={p} />)}
          </div>
        </section>
      )}
    </>
  );
}

function DetailSkeleton() {
  return (
    <div className="grid gap-10 md:grid-cols-2" aria-busy>
      <div className="aspect-square animate-pulse rounded-card bg-sky-soft" />
      <div className="space-y-4">
        <div className="h-10 w-3/4 animate-pulse rounded bg-line" />
        <div className="h-4 w-1/2 animate-pulse rounded bg-line" />
        <div className="h-40 animate-pulse rounded bg-line" />
      </div>
    </div>
  );
}

export default function ProductPage({ params }: PageProps<"/products/[slug]">) {
  return (
    <div className="mx-auto max-w-6xl px-5 py-10">
      <Suspense fallback={<DetailSkeleton />}>
        <ProductDetail params={params} />
      </Suspense>
    </div>
  );
}
