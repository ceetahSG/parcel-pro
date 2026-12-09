import { Suspense } from "react";
import type { Metadata } from "next";
import { ParcelsBrowser } from "@/components/admin/parcels-browser";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Oversight Parcels",
};

/**
 * All-parcels oversight (Stage 14, ADM-03). The list itself is a client
 * component — search/filters/sort/page live in the URL, and the detail
 * dialog (parties, money, append-only timeline, payments) is read-only:
 * this page never mutates a parcel.
 */
export default function AdminParcelsPage() {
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
      <ParcelsBrowser />
    </Suspense>
  );
}
