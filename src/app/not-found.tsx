import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid flex-1 place-items-center px-5 py-24 text-center">
      <div>
        <p className="text-sm font-semibold text-brand">404</p>
        <h1 className="mt-2 text-2xl font-semibold">We couldn&apos;t find that page</h1>
        <Link href="/" className="mt-6 inline-flex h-9 items-center rounded-full bg-brand px-6 text-xs font-medium text-white">Back home</Link>
      </div>
    </main>
  );
}
