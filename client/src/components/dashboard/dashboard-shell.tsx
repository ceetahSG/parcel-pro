import type { ReactNode } from "react";
import type { AuthUser } from "@/lib/auth-types";
import { DashboardNav } from "./dashboard-nav";

interface DashboardShellProps {
  user: AuthUser;
  children: ReactNode;
}

/**
 * Consistent dashboard chrome: role-based sidebar on desktop, horizontal
 * section chips on small screens, content column on the right.
 * The global SiteHeader remains the site top header above this shell.
 */
export function DashboardShell({ user, children }: DashboardShellProps) {
  return (
    <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-start">
      <aside className="hidden lg:block">
        <div className="sticky top-6 rounded-xl bg-card p-3 ring-1 ring-foreground/10">
          <p className="mb-2 px-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Navigation
          </p>
          <DashboardNav role={user.role} />
        </div>
      </aside>

      <div className="min-w-0 space-y-6">
        <div className="lg:hidden">
          <DashboardNav role={user.role} orientation="horizontal" />
        </div>
        {children}
      </div>
    </div>
  );
}
