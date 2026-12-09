import { Suspense } from "react";
import type { Metadata } from "next";
import { BranchesBrowser } from "@/components/admin/branches-browser";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Manage Branches",
};

/**
 * Branch management (Stage 14, ADM-02). The list itself is a client
 * component — search/status/page live in the URL and every mutation is
 * validated by the API (unique codes, required fields, status via the
 * dedicated endpoint only).
 */
export default function AdminBranchesPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-2">
          <Skeleton className="h-8 w-48 rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      }
    >
      <BranchesBrowser />
    </Suspense>
  );
}
