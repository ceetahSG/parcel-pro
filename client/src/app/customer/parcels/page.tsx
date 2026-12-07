import type { Metadata } from "next";
import { EndpointPlaceholder } from "@/components/dashboard/endpoint-placeholder";

export const metadata: Metadata = {
  title: "My Parcels",
};

export default function CustomerParcelsPage() {
  return (
    <div className="space-y-4">
      <EndpointPlaceholder
        title="All parcels"
        description="Your complete parcel history with filters by status, date and search — paginated."
        endpoint="GET /api/v1/parcels"
        note="Out of scope for Stage 6 (dashboards only). Contract: docs/api-design.md §3.3. Owner scoping is enforced server-side by Express, never by the UI."
      />
    </div>
  );
}
