"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { UserRole } from "@/lib/auth-types";
import { cn } from "cn";
import { dashboardNavItems, isNavActive } from "./nav-config";

interface DashboardNavProps {
  role: UserRole;
  orientation?: "vertical" | "horizontal";
}

/**
 * Sidebar navigation (desktop) and chip navigation (mobile) for dashboards.
 * Active state is derived from the route; authorisation stays on the server.
 */
export function DashboardNav({ role, orientation = "vertical" }: DashboardNavProps) {
  const pathname = usePathname();
  const items = dashboardNavItems(role);

  if (orientation === "horizontal") {
    return (
      <nav aria-label="Dashboard sections" className="flex gap-1.5 overflow-x-auto pb-1">
        {items.map((item) => {
          const active = isNavActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <item.icon className="size-3.5" aria-hidden />
              {item.label}
            </Link>
          );
        })}
      </nav>
    );
  }

  return (
    <nav aria-label="Dashboard sections" className="flex flex-col gap-1">
      {items.map((item) => {
        const active = isNavActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <item.icon className="size-4 shrink-0" aria-hidden />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
