"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, CreditCard, GitBranch, Package } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";

const REPORT_TABS = [
  { href: "/admin/reports", label: "Analytics", icon: BarChart3 },
  { href: "/admin/reports/parcels", label: "Parcel Reports", icon: Package },
  { href: "/admin/reports/branches", label: "Branch Performance", icon: GitBranch },
  { href: "/admin/reports/payments", label: "Payment & COD", icon: CreditCard },
] as const;

export function ReportsNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Reports sections" className="flex flex-wrap gap-2">
      {REPORT_TABS.map((tab) => {
        const active = pathname === tab.href;
        const Icon = tab.icon;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={cn(
              buttonVariants({
                variant: active ? "default" : "outline",
                size: "sm",
              }),
              "gap-1.5",
            )}
          >
            <Icon aria-hidden className="size-3.5" />
            <span>{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
