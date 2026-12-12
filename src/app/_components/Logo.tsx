import Link from "next/link";

export function Logo() {
  return (
    <Link href="/" className="inline-flex items-center gap-1.5 text-lg font-bold text-ink" aria-label="Snooze home">
      <svg width="22" height="16" viewBox="0 0 22 16" aria-hidden>
        <path d="M1 9a10 10 0 0 1 20 0v5a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2Z" fill="#e8458b" />
        <path d="M5 9h12" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
      </svg>
      Snooze
    </Link>
  );
}
