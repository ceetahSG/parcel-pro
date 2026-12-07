import type { Metadata } from "next";
import Link from "next/link";
import { ParcelsBrowser } from "@/components/parcel/parcels-browser";
import { buttonVariants } from "@/components/ui/button";
import { requireServerAuth } from "@/lib/auth-server";

export const metadata: Metadata = {
  title: "My Parcels",
  description:
    "Every parcel you've booked, with status filters, pagination and links to full details.",
};

/**
 * Protected customer route. The server-side guard is the authoritative
 * check; Express independently re-enforces CUSTOMER + ownership on every
 * list/detail/timeline request.
 */
export default async function CustomerParcelsPage() {
  await requireServerAuth(["CUSTOMER"]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">My parcels</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Filter by status, then open a parcel for its full details and
            tracking timeline.
          </p>
        </div>
        <Link href="/customer/book" className={buttonVariants()}>
          Book a parcel
        </Link>
      </div>

      <ParcelsBrowser />
    </div>
  );
}
