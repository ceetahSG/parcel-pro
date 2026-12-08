import { Suspense } from "react";
import type { Metadata } from "next";
import { OperatorParcelsBrowser } from "@/components/operator/operator-parcels-browser";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Branch Parcels",
};

/**
 * Branch parcel queue (Stage 12). The list itself is a client component —
 * view/page/search live in the URL and the API derives the branch scope
 * from the session, so nothing branch-specific is ever client-supplied.
 */
export default function OperatorParcelsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-2">
          <Skeleton className="h-8 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      }
    >
      <OperatorParcelsBrowser />
    </Suspense>
  );
}
