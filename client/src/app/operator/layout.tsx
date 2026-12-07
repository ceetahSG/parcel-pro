import { Suspense, type ReactNode } from "react";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { ProtectedShell } from "@/components/layout/protected-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { requireServerAuth } from "@/lib/auth-server";

async function OperatorGuard({ children }: { children: ReactNode }) {
  const { user } = await requireServerAuth(["OPERATOR"]);

  return (
    <ProtectedShell
      user={user}
      title="Branch Operator Workspace"
      subtitle={`Signed in as ${user.name} · Branch-scoped access`}
    >
      <DashboardShell user={user}>{children}</DashboardShell>
    </ProtectedShell>
  );
}

export default function OperatorLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      }
    >
      <OperatorGuard>{children}</OperatorGuard>
    </Suspense>
  );
}
