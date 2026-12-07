import { Suspense, type ReactNode } from "react";
import { ProtectedShell } from "@/components/layout/protected-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { requireServerAuth } from "@/lib/auth-server";

async function CustomerGuard({ children }: { children: ReactNode }) {
  const { user } = await requireServerAuth(["CUSTOMER"]);

  return (
    <ProtectedShell
      user={user}
      title="Customer Portal"
      subtitle={`Signed in as ${user.name} (${user.email})`}
    >
      {children}
    </ProtectedShell>
  );
}

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      }
    >
      <CustomerGuard>{children}</CustomerGuard>
    </Suspense>
  );
}
