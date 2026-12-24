import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { LogoutButton } from "@/components/logout-button";
import { DashboardNav } from "@/components/dashboard-nav";

export const metadata: Metadata = { title: "Admin dashboard | Matrix Intertech", robots: { index: false, follow: false }, alternates: { canonical: null }, openGraph: null, twitter: null };

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();

  return (
    <div className="min-h-screen bg-warm text-charcoal lg:grid lg:grid-cols-[18rem_1fr]">
      <aside className="border-r border-white/10 bg-brand-dark p-5 text-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-72 lg:shrink-0 lg:flex-col lg:overflow-y-auto lg:overscroll-contain">
        <Link href="/dashboard" className="block border-b border-white/15 pb-5 text-xl font-semibold">
          Matrix <span className="text-gold">Admin</span>
        </Link>
        <DashboardNav />
        <div className="mt-6 lg:mt-auto lg:pt-6">
          <LogoutButton />
        </div>
      </aside>
      <main className="min-w-0 p-5 sm:p-8 lg:p-10">{children}</main>
    </div>
  );
}
