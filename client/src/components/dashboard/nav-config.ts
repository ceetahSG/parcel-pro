/**
 * Role-aware sidebar navigation for the three dashboards.
 * Plain module (no "use client") so both the server shell and the client
 * nav component can import it.
 */
import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  CreditCard,
  GitBranch,
  Inbox,
  LayoutDashboard,
  Package,
  PackagePlus,
  Search,
  User,
  UserCog,
} from "lucide-react";
import type { UserRole } from "@/lib/auth-types";

export interface DashboardNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export function dashboardNavItems(role: UserRole): DashboardNavItem[] {
  switch (role) {
    case "ADMIN":
      return [
        { href: "/admin", label: "Overview", icon: LayoutDashboard },
        { href: "/admin/parcels", label: "Parcels", icon: Package },
        { href: "/admin/branches", label: "Branches", icon: GitBranch },
        { href: "/admin/payments", label: "Payments", icon: CreditCard },
        { href: "/admin/users", label: "Users", icon: UserCog },
        { href: "/admin/reports", label: "Reports", icon: BarChart3 },
        { href: "/profile", label: "Profile", icon: User },
      ];
    case "OPERATOR":
      return [
        { href: "/operator", label: "Overview", icon: LayoutDashboard },
        { href: "/operator/parcels", label: "Branch Parcels", icon: Inbox },
        { href: "/profile", label: "Profile", icon: User },
      ];
    case "CUSTOMER":
    default:
      return [
        { href: "/customer", label: "Overview", icon: LayoutDashboard },
        { href: "/customer/book", label: "Book Parcel", icon: PackagePlus },
        { href: "/customer/parcels", label: "My Parcels", icon: Package },
        { href: "/track", label: "Track", icon: Search },
        { href: "/profile", label: "Profile", icon: User },
      ];
  }
}

/** Active state for a pathname: exact match for index routes, prefix otherwise. */
export function isNavActive(pathname: string, href: string): boolean {
  if (href === "/customer" || href === "/operator" || href === "/admin") {
    return pathname === href;
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}
