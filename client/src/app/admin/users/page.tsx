import type { Metadata } from "next";
import { EndpointPlaceholder } from "@/components/dashboard/endpoint-placeholder";

export const metadata: Metadata = {
  title: "Manage Users",
};

export default function AdminUsersPage() {
  return (
    <div className="space-y-4">
      <EndpointPlaceholder
        title="User management"
        description="Search and filter all users by role/status, suspend, deactivate and reactivate accounts, and view user detail."
        endpoint="GET /api/v1/admin/users"
        note="The endpoint is live and admin-only (RBAC enforced in Express), but the management UI is out of scope for Stage 6 — the admin dashboard reads it read-only for totals and recent accounts. Contract: docs/api-design.md §3.5."
      />
    </div>
  );
}
