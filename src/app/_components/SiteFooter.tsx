import Link from "next/link";

const columns = [
  { title: "Support", links: ["Contact Us", "Shipping Information", "Order Tracking", "Return Policy", "Payment Method"] },
  { title: "About Us", links: ["Our Story", "Mission & Values", "Testimonials", "Careers", "Brand Partnerships"] },
  { title: "Resources", links: ["Sleep Tips & Guides", "Health Benefits", "Research Studies", "Newsletter Signup", "Sleep Disorders Info"] },
];

export function SiteFooter() {
  return (
    <footer className="relative mt-20 overflow-hidden bg-sky-soft">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 md:grid-cols-[1fr_1fr_1fr_1.6fr]">
        {columns.map((c) => (
          <div key={c.title}>
            <h3 className="text-sm font-semibold">{c.title}</h3>
            <ul className="mt-3 space-y-1.5 text-xs text-body">
              {c.links.map((l) => (
                <li key={l}>{l === "Order Tracking" ? <Link href="/orders" className="hover:text-brand">{l}</Link> : l}</li>
              ))}
            </ul>
          </div>
        ))}
        <div>
          <h3 className="text-sm font-semibold">Subscribe to Our Newsletter</h3>
          <p className="mt-3 text-xs">For exclusive offers, sleep tips, and the latest updates on Snooze products, subscribe to our newsletter.</p>
          <div className="mt-4 border-b border-ink/20 pb-2 text-xs text-muted">Enter your email</div>
          <span className="mt-3 inline-flex h-7 items-center rounded-full bg-brand px-4 text-[11px] font-medium text-white" aria-disabled>Subscribe</span>
          <p className="mt-2 text-[10px] text-muted">Newsletter sign-up is coming soon.</p>
        </div>
      </div>
      <p aria-hidden className="pointer-events-none absolute inset-x-0 bottom-6 select-none text-center text-[9rem] font-bold leading-none tracking-tight text-white/60">snooze</p>
      <div className="relative mx-auto flex max-w-6xl items-center justify-between border-t border-ink/10 px-5 py-4 text-[11px] text-muted">
        <div className="flex gap-4"><span>Terms &amp; Conditions</span><span>Privacy Policy</span></div>
        <span>© 2026 Snooze. All Rights Reserved</span>
        <a href="#top" className="rounded-full border border-ink/20 px-3 py-1 hover:text-ink">Back to Top</a>
      </div>
    </footer>
  );
}
