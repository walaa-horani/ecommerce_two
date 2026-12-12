import type { Metadata } from "next";
import { Logo } from "../_components/Logo";

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex min-h-full flex-col bg-sky-tint">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-5">
          <div className="flex items-center gap-3"><Logo /><span className="rounded-full bg-periwinkle px-2 py-0.5 text-[10px] font-semibold text-white">Admin</span></div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
    </div>
  );
}
