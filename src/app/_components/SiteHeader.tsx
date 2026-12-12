import Link from "next/link";
import { AnnouncementBar } from "./AnnouncementBar";
import { CartLink } from "./CartLink";
import { HeartIcon, UserIcon } from "./icons";
import { Logo } from "./Logo";

const nav = [
  { href: "/catalogue", label: "Our Products" },
  { href: "/#about", label: "About Us" },
  { href: "/#blog", label: "Blog" },
  { href: "/orders", label: "Track Order" },
];

export function SiteHeader() {
  return (
    <header>
      <AnnouncementBar />
      <div className="mx-auto grid h-14 max-w-6xl grid-cols-3 items-center px-5">
        <nav aria-label="Main" className="hidden gap-6 text-xs text-ink md:flex">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className="hover:text-brand">{n.label}</Link>
          ))}
        </nav>
        <div className="col-start-2 flex justify-center"><Logo /></div>
        <div className="col-start-3 flex items-center justify-end gap-1.5">
          <span className="grid h-8 w-8 place-items-center rounded-full text-ink" aria-hidden><HeartIcon /></span>
          <Link href="/orders" className="grid h-8 w-8 place-items-center rounded-full text-ink hover:bg-brand-soft" aria-label="My orders"><UserIcon /></Link>
          <CartLink />
        </div>
      </div>
    </header>
  );
}
