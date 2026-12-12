import Link from "next/link";

export function Breadcrumb({ current }: { current: string }) {
  return (
    <nav aria-label="Breadcrumb" className="text-xs text-muted">
      <Link href="/" className="hover:text-ink">Menu</Link>
      <span className="mx-2">›</span>
      <span className="text-ink">{current}</span>
    </nav>
  );
}
