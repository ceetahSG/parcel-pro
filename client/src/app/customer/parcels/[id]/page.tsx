import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ParcelDetailPanel } from "@/components/parcel/parcel-detail-panel";
import { requireServerAuth } from "@/lib/auth-server";

export const metadata: Metadata = {
  title: "Parcel details",
  description:
    "Full parcel details and the tracking timeline, in Bangladesh time.",
};

/**
 * Protected customer route for one parcel. The server guard verifies the
 * session and role; ownership itself is enforced by the Express API (a
 * foreign parcel id is a 404, never a 403).
 */
export default async function ParcelDetailPage({
  params,
}: PageProps<"/customer/parcels/[id]">) {
  await requireServerAuth(["CUSTOMER"]);
  const { id } = await params;

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Link
          href="/customer/parcels"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          <ArrowLeft aria-hidden className="size-4" />
          All parcels
        </Link>
        <h1 className="text-xl font-semibold tracking-tight">Parcel details</h1>
      </div>
      <ParcelDetailPanel id={id} />
    </div>
  );
}
