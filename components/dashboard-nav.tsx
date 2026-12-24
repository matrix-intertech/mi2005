"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BriefcaseBusiness, Building2, Inbox, LayoutDashboard } from "lucide-react";

const links = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/enquiries", label: "Enquiries", icon: Inbox },
  { href: "/dashboard/careers", label: "Careers", icon: BriefcaseBusiness },
  { href: "/dashboard/portfolio", label: "Portfolio Management", icon: Building2 },
  { href: "/dashboard/applications", label: "Applications", icon: Inbox },
];

export function DashboardNav() {
  const pathname = usePathname();
  return (
    <nav className="mt-6 flex gap-2 overflow-x-auto lg:block lg:space-y-2 lg:overflow-x-visible" aria-label="Dashboard navigation">
      {links.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined} className={`flex shrink-0 items-center gap-3 px-3 py-2.5 text-sm font-semibold transition ${active ? "bg-primary text-white hover:bg-primary-hover" : "text-white/85 hover:bg-white/10 hover:text-white"}`}>
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
