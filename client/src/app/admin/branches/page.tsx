import type { Metadata } from "next";
import { EndpointPlaceholder } from "@/components/dashboard/endpoint-placeholder";

export const metadata: Metadata = {
  title: "Manage Branches",
};

export default function AdminBranchesPage() {
  return (
    <div className="space-y-4">
      <EndpointPlaceholder
        title="Branch management"
        description="List all branches (including inactive), create a branch, edit details and activate/inactivate."
        endpoint="GET /api/v1/admin/branches"
        note="Out of scope for Stage 6 (no branch CRUD in this stage). Contract: docs/api-design.md §3.5. The only branch route registered today is the public read API (GET /api/v1/public/branches)."
      />
    </div>
  );
}
