import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { requireServerAuth } from "@/lib/auth-server";
import { roleHomePath } from "@/lib/auth-types";

async function DashboardRedirect() {
  const { user } = await requireServerAuth();
  redirect(roleHomePath(user.role));
  return null;
}

export default function DashboardPage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-8 sm:px-6">
      <Suspense fallback={<Skeleton className="h-48 w-full rounded-xl" />}>
        <DashboardRedirect />
      </Suspense>
    </div>
  );
}
