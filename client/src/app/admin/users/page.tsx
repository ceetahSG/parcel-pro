import { Suspense } from "react";
import type { Metadata } from "next";
import { UsersBrowser } from "@/components/admin/users-browser";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Manage Users",
};

/**
 * User management (Stage 14, ADM-03/ADM-04). The list is a client
 * component — role/status/search/page live in the URL; operator creation
 * and account status changes are validated by the API (admin-only, no
 * self-registration, required reason, last-admin protection).
 */
export default function AdminUsersPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-2">
          <Skeleton className="h-8 w-48 rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      }
    >
      <UsersBrowser />
    </Suspense>
  );
}
