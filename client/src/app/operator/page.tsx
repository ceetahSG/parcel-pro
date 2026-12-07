import { Suspense } from "react";
import type { Metadata } from "next";
import { CircleCheck, Inbox, MapPin, Send, Truck } from "lucide-react";
import { EndpointPlaceholder } from "@/components/dashboard/endpoint-placeholder";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { SummaryCard } from "@/components/dashboard/summary-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { serverApiRequest } from "@/lib/api-server";
import { requireServerAuth } from "@/lib/auth-server";
import { roleLabel } from "@/lib/auth-types";
import {
  branchDisplayAddress,
  branchDisplayName,
  firstName,
  type PublicBranch,
} from "@/lib/user-display";

export const metadata: Metadata = {
  title: "Operator Dashboard",
};

const OPERATOR_ENDPOINT_HINT = "Operator dashboard API not available yet (Phase 3).";

type BranchState =
  | { status: "ok"; branch: PublicBranch }
  | { status: "unassigned" }
  | { status: "not-found" }
  | { status: "error"; message: string };

async function resolveOperatorBranch(branchId: string | null): Promise<BranchState> {
  if (!branchId) {
    return { status: "unassigned" };
  }
  try {
    const { data } = await serverApiRequest<PublicBranch[]>("/api/v1/public/branches");
    const branch = data.find((item) => String(item._id ?? item.id) === branchId);
    if (!branch) {
      return { status: "not-found" };
    }
    return { status: "ok", branch };
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "Could not load branch details.",
    };
  }
}

function BranchInfoCard({ state }: { state: BranchState }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <MapPin className="size-4 text-muted-foreground" aria-hidden />
          <CardTitle>Assigned branch</CardTitle>
        </div>
        <CardDescription>
          Your branch scope comes from your account on the server — the client never
          chooses which branch&apos;s data to show.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {state.status === "ok" ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium">{branchDisplayName(state.branch)}</p>
              <p className="text-sm text-muted-foreground">
                {branchDisplayAddress(state.branch) ?? "Address not set yet."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline" className="font-mono">
                {state.branch.branchCode}
              </Badge>
              {state.branch.phone ? (
                <Badge variant="secondary">{state.branch.phone}</Badge>
              ) : null}
            </div>
          </div>
        ) : (
          <Alert>
            <MapPin />
            <AlertTitle>
              {state.status === "unassigned"
                ? "No branch assigned"
                : state.status === "not-found"
                  ? "Assigned branch not found"
                  : "Branch details unavailable"}
            </AlertTitle>
            <AlertDescription>
              {state.status === "unassigned"
                ? "Your account has no branchId. An administrator must assign you an active branch before branch data can be shown."
                : state.status === "not-found"
                  ? "Your assigned branch does not appear in the active branch list. Contact an administrator."
                  : state.message}
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}

async function OperatorDashboardContent() {
  const { user } = await requireServerAuth(["OPERATOR"]);
  const branchState = await resolveOperatorBranch(user.branchId);

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              Welcome back, {firstName(user.name)}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Branch-scoped operations overview for your assigned branch.
            </p>
          </div>
          <Badge variant="secondary">{roleLabel(user.role)}</Badge>
        </div>
      </section>

      <BranchInfoCard state={branchState} />

      <section aria-label="Branch parcel summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Incoming" icon={Inbox} value={null} hint={OPERATOR_ENDPOINT_HINT} />
        <SummaryCard label="Received" icon={CircleCheck} value={null} hint={OPERATOR_ENDPOINT_HINT} />
        <SummaryCard label="Out for Delivery" icon={Truck} value={null} hint={OPERATOR_ENDPOINT_HINT} />
        <SummaryCard label="Failed" icon={Send} value={null} hint={OPERATOR_ENDPOINT_HINT} />
      </section>

      <EndpointPlaceholder
        title="Recent branch parcel activity"
        description="The latest movements of parcels touching your branch — receive, dispatch, deliver, fail — will appear here."
        endpoint="GET /api/v1/operator/parcels"
        note="Contract exists in docs/api-design.md §3.4 (branch scope derived server-side from the session user); the endpoint is not built yet. No cross-branch data is shown or simulated."
      />

      <QuickActions
        actions={[
          {
            href: "/operator/parcels",
            label: "Branch Parcel Queue",
            description: "Incoming, at-branch and destined parcels for your branch.",
            icon: Inbox,
          },
          {
            label: "Receive Incoming Parcel",
            description: "BOOKED → RECEIVED_AT_ORIGIN workflow (Phase 3 endpoint).",
            icon: Send,
          },
          {
            label: "Report Delivery Outcome",
            description: "Deliver or mark failed with a reason (Phase 3 endpoint).",
            icon: CircleCheck,
          },
        ]}
      />
    </div>
  );
}

export default function OperatorDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="h-28 animate-pulse rounded-xl bg-muted" />
          <div className="h-28 animate-pulse rounded-xl bg-muted" />
          <div className="h-28 animate-pulse rounded-xl bg-muted" />
          <div className="h-28 animate-pulse rounded-xl bg-muted" />
        </div>
      }
    >
      <OperatorDashboardContent />
    </Suspense>
  );
}
