import { Suspense } from "react";
import type { Metadata } from "next";
import { PaymentsBrowser } from "@/components/admin/payments-browser";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Payment Monitoring",
};

/**
 * Payment monitoring (Stage 14, ADM-06) — strictly read-only. The list is a
 * client component: kind/method/status/branch/date-range/page live in the
 * URL, and the detail dialog only ever reads the gateway-owned payment and
 * its verification events.
 */
export default function AdminPaymentsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-2">
          <Skeleton className="h-8 w-48 rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      }
    >
      <PaymentsBrowser />
    </Suspense>
  );
}
