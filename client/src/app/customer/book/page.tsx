import type { Metadata } from "next";
import { EndpointPlaceholder } from "@/components/dashboard/endpoint-placeholder";

export const metadata: Metadata = {
  title: "Book a Parcel",
};

export default function BookParcelPage() {
  return (
    <div className="space-y-4">
      <EndpointPlaceholder
        title="Parcel booking"
        description="Sender/receiver details, addresses, weight and charge preview, then payment — the full booking flow will live here."
        endpoint="POST /api/v1/parcels"
        note="Out of scope for Stage 6 (dashboards only). The contract exists in docs/api-design.md §3.3 and requires an Idempotency-Key. No booking form is stubbed with fake submission."
      />
    </div>
  );
}
