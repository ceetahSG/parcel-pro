import type { Metadata } from "next";
import { EndpointPlaceholder } from "@/components/dashboard/endpoint-placeholder";

export const metadata: Metadata = {
  title: "Manage Parcels",
};

export default function AdminParcelsPage() {
  return (
    <div className="space-y-4">
      <EndpointPlaceholder
        title="Parcel oversight"
        description="Search and filter all parcels, open full detail with timeline and payments, and cancel where the state machine allows."
        endpoint="GET /api/v1/admin/parcels"
        note="Out of scope for Stage 6 (no parcel workflows in this stage). Contract: docs/api-design.md §3.5."
      />
    </div>
  );
}
