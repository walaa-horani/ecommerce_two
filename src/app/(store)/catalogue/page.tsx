import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { catalogQuerySchema, type CatalogQuery } from "@/modules/catalog";
import { Breadcrumb } from "../../_components/Breadcrumb";
import { ArrowLeft, ArrowRight, SearchIcon } from "../../_components/icons";
import { ProductCard } from "../../_components/ProductCard";
import { cachedProducts } from "../../_lib/catalog";

export const metadata: Metadata = { title: "Catalogue" };

const sorts = [
  { value: "popularity", label: "Popularity" },
  { value: "price-asc", label: "Price: Low to High" },
  { value: "price-desc", label: "Price: High to Low" },
  { value: "name", label: "Name" },
] as const;

function href(q: CatalogQuery, page: number): string {
  const p = new URLSearchParams();
  if (q.q) p.set("q", q.q);
  if (q.sort !== "popularity") p.set("sort", q.sort);
  if (page > 1) p.set("page", String(page));
  const s = p.toString();
  return s ? `/catalogue?${s}` : "/catalogue";
}

function pageList(current: number, pages: number): (number | "…")[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const set = new Set([1, 2, 3, current, pages - 2, pages - 1, pages].filter((n) => n >= 1 && n <= pages));
  const sorted = [...set].sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1]! > 1) out.push("…");
    out.push(n);
  });
  return out;
}

async function Results({ searchParams }: { searchParams: PageProps<"/catalogue">["searchParams"] }) {
  const raw = await searchParams;
  const query = catalogQuerySchema.parse({
    q: typeof raw.q === "string" ? raw.q : undefined,
    sort: typeof raw.sort === "string" ? raw.sort : undefined,
    page: typeof raw.page === "string" ? raw.page : undefined,
  });
  const { products, page, pages, total } = await cachedProducts(query);

  return (
    <>
      <form className="mt-6 flex flex-wrap items-center justify-between gap-3" action="/catalogue">
        <label className="flex h-9 w-full max-w-xs items-center gap-2 rounded-full border border-line px-4 text-xs">
          <SearchIcon width={14} height={14} className="text-muted" />
          <span className="sr-only">Search product</span>
          <input name="q" defaultValue={query.q ?? ""} placeholder="Search product..." className="w-full bg-transparent outline-none placeholder:text-muted" maxLength={60} />
        </label>
        <label className="flex items-center gap-2 text-xs text-muted">
          Sort By
          <select name="sort" defaultValue={query.sort} className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-medium text-ink">
            {sorts.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <button type="submit" className="rounded-full bg-brand px-3 py-1.5 text-[11px] font-medium text-white">Apply</button>
        </label>
      </form>

      {products.length === 0 ? (
        <p className="mt-16 text-center text-sm text-muted">No products match “{query.q}”.</p>
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-5 md:grid-cols-3">
          {products.map((p) => <ProductCard key={p.sku} product={p} />)}
        </div>
      )}

      <nav aria-label="Pagination" className="mt-10 flex items-center justify-between text-xs">
        {page > 1 ? (
          <Link href={href(query, page - 1)} className="inline-flex items-center gap-1.5 text-ink"><ArrowLeft width={14} height={14} /> Previous</Link>
        ) : <span className="inline-flex items-center gap-1.5 text-muted"><ArrowLeft width={14} height={14} /> Previous</span>}
        <ol className="flex items-center gap-1">
          {pageList(page, pages).map((n, i) =>
            n === "…" ? <li key={`gap-${i}`} className="px-2 text-muted">…</li> : (
              <li key={n}>
                <Link href={href(query, n)} aria-current={n === page ? "page" : undefined}
                  className={`grid h-7 w-7 place-items-center rounded-full ${n === page ? "bg-brand-soft font-semibold text-brand" : "text-ink hover:bg-brand-tint"}`}>{n}</Link>
              </li>
            ),
          )}
        </ol>
        {page < pages ? (
          <Link href={href(query, page + 1)} className="inline-flex items-center gap-1.5 text-ink">Next <ArrowRight width={14} height={14} /></Link>
        ) : <span className="inline-flex items-center gap-1.5 text-muted">Next <ArrowRight width={14} height={14} /></span>}
      </nav>
      <p className="mt-3 text-center text-[11px] text-muted">{total} products</p>
    </>
  );
}

function GridSkeleton() {
  return (
    <div className="mt-[4.5rem] grid grid-cols-2 gap-5 md:grid-cols-3" aria-busy>
      {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-64 animate-pulse rounded-card bg-brand-tint" />)}
    </div>
  );
}

export default function CataloguePage({ searchParams }: PageProps<"/catalogue">) {
  return (
    <div className="mx-auto max-w-6xl px-5 py-6">
      <Breadcrumb current="Catalogue" />
      <section className="mt-4 flex min-h-40 flex-col justify-center rounded-card bg-gradient-to-r from-sky-soft via-brand-tint to-brand-soft p-8">
        <h1 className="text-3xl font-semibold">Sleep Better, Live Better</h1>
        <p className="mt-2 max-w-sm text-xs">Prioritize your sleep by fueling your body with the right nutrients and wake up feeling refreshed and rejuvenated.</p>
        <span className="mt-4 inline-flex h-7 w-fit items-center rounded-full bg-brand px-4 text-[11px] font-medium text-white">Get 10% Off</span>
      </section>
      <Suspense fallback={<GridSkeleton />}>
        <Results searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
