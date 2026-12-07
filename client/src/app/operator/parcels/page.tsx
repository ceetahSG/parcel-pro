import type { Metadata } from "next";
import { EndpointPlaceholder } from "@/components/dashboard/endpoint-placeholder";

export const metadata: Metadata = {
  title: "Branch Parcels",
};

export default function OperatorParcelsPage() {
  return (
    <div className="space-y-4">
      <EndpointPlaceholder
        title="Branch parcel queue"
        description="Branch-scoped parcel lists (incoming, at branch, booked here, destined here) with receive, dispatch, deliver and fail actions."
        endpoint="GET /api/v1/operator/parcels"
        note="Out of scope for Stage 6 (dashboards only). Contract: docs/api-design.md §3.4 — the branch is derived from the session user on the server, so cross-branch data can never be requested from here."
      />
    </div>
  );
}
