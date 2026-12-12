import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, MoonIcon } from "../_components/icons";
import { ProductCard } from "../_components/ProductCard";
import { SectionTitle } from "../_components/SectionTitle";
import { cachedFeatured } from "../_lib/catalog";

const ingredients = [
  { name: "Melatonin", text: "Small supplement gives better sleep, relaxing results.", side: "left" },
  { name: "Magnesium", text: "Deliciously sleep design, formulated for sleep wellness.", side: "left" },
  { name: "L-Theanine", text: "Encourages relaxing sleep, calming activity, sleep wellness.", side: "left" },
  { name: "Ashwagandha", text: "Lower stress, boost sleep, quality restful sleep.", side: "right" },
  { name: "Hemp Extract", text: "To alleviate anxiety and promote a calm sleep.", side: "right" },
  { name: "Gaba", text: "Fosters peace, calmness, and promotes relaxation.", side: "right" },
] as const;

const posts = [
  { title: "How Quality Rest Impacts Your Health", text: "Sleep is often underestimated in its importance, but it's fundamental to overall health and wellbeing." },
  { title: "The Connection Between Nutrition And Rest", text: "The saying “you are what you eat” extends beyond physical health; it influences how well you sleep." },
];

function IngredientCard({ name, text }: { name: string; text: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-white/90 p-3 shadow-card">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sky-soft text-periwinkle"><MoonIcon width={16} height={16} /></span>
      <div>
        <p className="text-sm font-semibold text-ink">{name}</p>
        <p className="text-[11px] leading-snug text-muted">{text}</p>
      </div>
    </div>
  );
}

async function FeaturedProducts() {
  const products = await cachedFeatured(null, 4);
  if (products.length === 0) return <p className="text-sm text-muted">Products are coming soon.</p>;
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
      {products.map((p) => <ProductCard key={p.sku} product={p} />)}
    </div>
  );
}

function CardsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4" aria-busy>
      {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-64 animate-pulse rounded-card bg-brand-tint" />)}
    </div>
  );
}

export default function HomePage() {
  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden bg-sky-soft">
        <div className="mx-auto max-w-6xl px-5 pb-24 pt-16 text-center">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight md:text-6xl">
            Better Sleep with <br />
            <span className="text-brand">Snooze</span> Products
          </h1>
          <p className="mx-auto mt-4 max-w-md text-xs leading-relaxed">
            Improve your nightly rest with Snooze Products. Natural ingredients promote relaxation, ensuring you wake up refreshed and rejuvenated.
          </p>
          <Link href="/catalogue" className="mt-6 inline-flex h-9 items-center rounded-full bg-brand px-6 text-xs font-medium text-white shadow-soft hover:bg-brand-dark">Shop Now</Link>
          <div aria-hidden className="pointer-events-none absolute left-8 top-10 text-[#f6c945]"><MoonIcon width={64} height={64} /></div>
          <div aria-hidden className="pointer-events-none absolute right-12 top-16 h-20 w-20 rounded-full border-4 border-dotted border-periwinkle/60" />
          <div aria-hidden className="absolute inset-x-0 bottom-0 h-16 rounded-t-[50%] bg-white/70" />
        </div>
      </section>

      {/* Ingredients */}
      <section id="about" className="bg-brand-soft">
        <div className="mx-auto grid max-w-6xl items-center gap-6 px-5 py-16 md:grid-cols-[1fr_auto_1fr]">
          <div className="grid gap-4">{ingredients.filter((i) => i.side === "left").map((i) => <IngredientCard key={i.name} {...i} />)}</div>
          <div className="grid place-items-center px-6 text-periwinkle" aria-hidden>
            <svg width="180" height="180" viewBox="0 0 24 24" fill="currentColor"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></svg>
          </div>
          <div className="grid gap-4">{ingredients.filter((i) => i.side === "right").map((i) => <IngredientCard key={i.name} {...i} />)}</div>
        </div>
      </section>

      {/* Products */}
      <section className="mx-auto max-w-6xl px-5 py-16">
        <div className="mb-8 flex items-end justify-between">
          <SectionTitle plain="You are also" accent="Like Products" />
          <div className="flex gap-2">
            <Link href="/catalogue" aria-label="Previous" className="grid h-8 w-8 place-items-center rounded-full bg-brand-soft text-brand"><ArrowLeft width={14} height={14} /></Link>
            <Link href="/catalogue" aria-label="See all products" className="grid h-8 w-8 place-items-center rounded-full bg-brand text-white"><ArrowRight width={14} height={14} /></Link>
          </div>
        </div>
        <Suspense fallback={<CardsSkeleton />}>
          <FeaturedProducts />
        </Suspense>
      </section>

      {/* Discount banner */}
      <section className="mx-auto max-w-6xl px-5">
        <div className="grid items-center gap-6 overflow-hidden rounded-card bg-brand-soft p-8 md:grid-cols-2">
          <div className="grid h-48 place-items-center rounded-2xl bg-white/60 text-brand" aria-hidden><MoonIcon width={72} height={72} /></div>
          <div>
            <h2 className="text-3xl font-semibold">Enjoy 20% Discount on <span className="text-brand">Snooze Orders</span></h2>
            <p className="mt-3 text-xs">Sleep better tonight. Use code SLEEP20 at checkout once discount codes launch.</p>
            <Link href="/catalogue" className="mt-5 inline-flex h-9 items-center rounded-full bg-brand px-6 text-xs font-medium text-white hover:bg-brand-dark">Shop Now</Link>
          </div>
        </div>
      </section>

      {/* Blog */}
      <section id="blog" className="mx-auto max-w-6xl px-5 py-16">
        <SectionTitle plain="Blog" accent="Post" className="mb-8" />
        <div className="grid gap-6 md:grid-cols-2">
          {posts.map((p) => (
            <article key={p.title}>
              <div className="h-48 rounded-card bg-gradient-to-br from-sky-soft to-brand-soft" aria-hidden />
              <h3 className="mt-4 text-sm font-semibold">{p.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed">{p.text}</p>
              <span className="mt-2 inline-block text-xs font-medium text-ink underline">Read More</span>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
