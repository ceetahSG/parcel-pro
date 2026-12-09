"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Eye, Package, Search, X } from "lucide-react";
import { ApiClientError, apiFetch, apiFetchWithMeta } from "@/lib/api-client";
import { formatPoisha } from "@/lib/booking";
import { roleLabel } from "@/lib/auth-types";
import {
  ADMIN_PARCEL_PAYMENT_STATUS_VALUES,
  buildAdminParcelsHref,
  buildAdminParcelsQuery,
  pageSummary,
  paymentKindLabel,
  paymentMethodName,
  parseAdminParcelsParams,
  type AdminBranchListItem,
  type AdminListMeta,
  type AdminParcelDetail,
  type AdminParcelListItem,
  type AdminParcelsParams,
  type AdminParty,
} from "@/lib/admin-display";
import {
  PARCEL_STATUS_LABELS,
  failureReasonLabel,
  formatDhakaDate,
  formatDhakaDateTime,
  parcelStatusLabel,
  paymentStatusLabel,
  paymentStatusTone,
} from "@/lib/parcel-display";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ParcelStatusBadge,
  PaymentMethodBadge,
  PaymentStatusBadge,
} from "@/components/parcel/status-badges";
import { AdminPagination } from "./admin-pagination";
import { FilterSelect } from "./filter-select";

interface ListFailure {
  message: string;
  requestId?: string;
}

/** Sort keys are whitelisted by the API — mirror them here for the select. */
const SORT_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "createdAt:desc", label: "Newest first" },
  { value: "createdAt:asc", label: "Oldest first" },
  { value: "trackingId:asc", label: "Tracking ID A–Z" },
  { value: "trackingId:desc", label: "Tracking ID Z–A" },
];

const describeFailure = (error: unknown, fallback: string): ListFailure => {
  if (error instanceof ApiClientError) {
    if (error.status === 401) {
      return { message: "Your session has expired. Please sign in again." };
    }
    if (error.status === 403) {
      return { message: "You don't have permission to view all parcels." };
    }
    return { message: error.message, requestId: error.requestId };
  }
  return { message: fallback };
};

/** Timeline actor roles: the shared labels for account roles, plus SYSTEM. */
const actorRoleLabel = (role: string): string => {
  if (role === "CUSTOMER" || role === "OPERATOR" || role === "ADMIN") return roleLabel(role);
  const words = role.replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const SectionTitle = ({ children }: { children: ReactNode }) => (
  <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{children}</h3>
);

const PartyCard = ({ label, party }: { label: string; party: AdminParty }) => (
  <div className="rounded-lg border bg-muted/30 p-3">
    <SectionTitle>{label}</SectionTitle>
    <p className="mt-1.5 text-sm font-medium">{party.name}</p>
    <p className="text-sm text-muted-foreground">{party.phone}</p>
    <p className="text-sm text-muted-foreground">{party.addressLine}</p>
    <p className="text-xs text-muted-foreground">
      {party.area}, {party.district}, {party.division}
    </p>
  </div>
);

const DetailSection = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-2">
    <SectionTitle>{title}</SectionTitle>
    {children}
  </section>
);

/**
 * The loaded body of the detail dialog: header, parties, money, routing,
 * the append-only timeline and the payment rows. Pure presentation of the
 * `GET /api/v1/admin/parcels/:id` payload — no actions, by design.
 */
function ParcelDetailBody({ data }: { data: AdminParcelDetail }) {
  const { parcel, timeline, payments } = data;

  return (
    <div className="space-y-4">
      {/* Header: identity, badges and the two timestamps */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-medium break-all">{parcel.trackingId}</span>
          <ParcelStatusBadge status={parcel.status} />
          <PaymentMethodBadge method={parcel.paymentMethod} />
          <PaymentStatusBadge status={parcel.paymentStatus} />
        </div>
        <p className="text-xs text-muted-foreground">
          Booked {formatDhakaDateTime(parcel.createdAt) ?? "—"} · Status updated{" "}
          {formatDhakaDateTime(parcel.statusUpdatedAt) ?? "—"}
        </p>
      </div>

      {/* Parties */}
      <DetailSection title="Parties">
        <div className="grid gap-3 sm:grid-cols-2">
          <PartyCard label="Sender" party={parcel.sender} />
          <PartyCard label="Receiver" party={parcel.receiver} />
        </div>
      </DetailSection>

      {/* Money */}
      <DetailSection title="Money">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Delivery fee</dt>
          <dd className="tabular-nums">{formatPoisha(parcel.deliveryFeePoisha)}</dd>
          <dt className="text-muted-foreground">COD product amount</dt>
          <dd className="tabular-nums">{formatPoisha(parcel.codProductAmountPoisha)}</dd>
          <dt className="text-muted-foreground">Total due</dt>
          <dd className="font-medium tabular-nums">{formatPoisha(parcel.totalDuePoisha)}</dd>
          <dt className="text-muted-foreground">Declared value</dt>
          <dd className="tabular-nums">
            {parcel.declaredValuePoisha !== null ? formatPoisha(parcel.declaredValuePoisha) : "—"}
          </dd>
          <dt className="text-muted-foreground">Billable weight</dt>
          <dd className="tabular-nums">{parcel.billableWeightKg} kg</dd>
          <dt className="text-muted-foreground">Weight</dt>
          <dd className="tabular-nums">{parcel.weightGrams} g</dd>
          <dt className="text-muted-foreground">Category</dt>
          <dd>{parcel.category ?? "—"}</dd>
          <dt className="text-muted-foreground">Description</dt>
          <dd>{parcel.description || "—"}</dd>
        </dl>
      </DetailSection>

      {/* Routing */}
      <DetailSection title="Routing">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Origin</dt>
          <dd>
            {parcel.origin
              ? `${parcel.origin.branchCode} — ${parcel.origin.name} · ${parcel.origin.district}`
              : "—"}
          </dd>
          <dt className="text-muted-foreground">Destination</dt>
          <dd>
            {parcel.destination
              ? `${parcel.destination.branchCode} — ${parcel.destination.name} · ${parcel.destination.district}`
              : "—"}
          </dd>
          <dt className="text-muted-foreground">Current branch</dt>
          <dd>
            {parcel.currentBranch
              ? `${parcel.currentBranch.branchCode} — ${parcel.currentBranch.name} · ${parcel.currentBranch.district}`
              : "—"}
          </dd>
          <dt className="text-muted-foreground">Customer</dt>
          <dd>
            {parcel.customer ? (
              <>
                {parcel.customer.name}
                <span className="text-muted-foreground"> · {parcel.customer.email}</span>
              </>
            ) : (
              "—"
            )}
          </dd>
        </dl>
      </DetailSection>

      {/* Timeline — append-only, oldest first (the API's order is the sequence) */}
      <DetailSection title="Timeline">
        <p className="text-xs text-muted-foreground">
          Append-only history, oldest first — recorded by the API and never edited here.
        </p>
        {timeline.length === 0 ? (
          <p className="text-sm text-muted-foreground">No history recorded yet.</p>
        ) : (
          <ol className="space-y-2">
            {timeline.map((item, index) => (
              <li key={item.id} className="rounded-lg border bg-muted/30 p-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums">
                    {index + 1}
                  </span>
                  <span className="text-sm font-medium">{item.eventType.replace(/_/g, " ")}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatDhakaDateTime(item.occurredAt) ?? "—"}
                  </span>
                </div>
                <p className="mt-1 text-sm">
                  {item.fromStatus
                    ? `${parcelStatusLabel(item.fromStatus)} → ${parcelStatusLabel(item.toStatus)}`
                    : parcelStatusLabel(item.toStatus)}
                  {item.attemptNo !== null ? ` · attempt ${item.attemptNo}` : ""}
                </p>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {item.branch ? <span>{item.branch.name}</span> : null}
                  {item.actorRole ? <span>{actorRoleLabel(item.actorRole)}</span> : null}
                  {item.failureReason ? (
                    <span className="text-destructive">
                      {failureReasonLabel(item.failureReason)}
                    </span>
                  ) : null}
                </div>
                {item.note ? (
                  <p className="mt-1 text-xs text-muted-foreground">Note: {item.note}</p>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </DetailSection>

      {/* Payments */}
      <DetailSection title="Payments">
        {payments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No payments recorded for this parcel.</p>
        ) : (
          <ul className="space-y-2">
            {payments.map((payment) => (
              <li key={payment.id} className="rounded-lg border bg-muted/30 p-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-sm font-medium">{paymentKindLabel(payment.kind)}</span>
                  <Badge variant={paymentStatusTone(payment.status)}>
                    {paymentStatusLabel(payment.status)}
                  </Badge>
                  <span className="text-sm font-medium tabular-nums">
                    {formatPoisha(payment.amountPoisha)}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>{paymentMethodName(payment.method)}</span>
                  <span>Attempt {payment.attemptNo}</span>
                  <span className="font-mono">{payment.transactionId ?? "—"}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {payment.paidAt ? <span>Paid {formatDhakaDateTime(payment.paidAt)}</span> : null}
                  {payment.failedAt ? (
                    <span>Failed {formatDhakaDateTime(payment.failedAt)}</span>
                  ) : null}
                  {payment.collectedAt ? (
                    <span>Collected {formatDhakaDateTime(payment.collectedAt)}</span>
                  ) : null}
                </div>
                {payment.kind === "COD" && payment.collectedBy ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Collected by {payment.collectedBy.name}
                    {payment.branch
                      ? ` · ${payment.branch.branchCode} — ${payment.branch.name}`
                      : ""}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </DetailSection>
    </div>
  );
}

/**
 * All-parcels oversight (Stage 14, ADM-03): tracking-ID search plus the
 * status/payment/origin/destination filters and sort, all keyed to the URL,
 * with a read-only detail dialog (parties, money, routing, append-only
 * timeline, payments). This view never mutates anything — status changes
 * happen at branches/operators by design.
 */
export function ParcelsBrowser() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const params = parseAdminParcelsParams((name) => searchParams.get(name) ?? undefined);
  const { search, status, paymentStatus, originBranchId, destinationBranchId, customerId, sort, page } =
    params;

  const [attempt, setAttempt] = useState(0);
  // State is keyed to the request: when any filter (or the retry counter)
  // changes, the key no longer matches and the UI shows loading until the
  // effect's async callback commits the new result.
  const requestKey = [
    search ?? "",
    status ?? "",
    paymentStatus ?? "",
    originBranchId ?? "",
    destinationBranchId ?? "",
    customerId ?? "",
    sort,
    page,
    attempt,
  ].join("|");
  const [state, setState] = useState<{
    key: string;
    loading: boolean;
    items: AdminParcelListItem[];
    meta: AdminListMeta | null;
    failure: ListFailure | null;
  }>({ key: requestKey, loading: true, items: [], meta: null, failure: null });

  // Branch options for the origin/destination selects. Loaded once, kept
  // separate from the list so a failure here can never break the parcels.
  const [branchOptions, setBranchOptions] = useState<{
    loading: boolean;
    items: AdminBranchListItem[];
    failed: boolean;
  }>({ loading: true, items: [], failed: false });

  const [detail, setDetail] = useState<{
    id: string;
    loading: boolean;
    data: AdminParcelDetail | null;
    failure: ListFailure | null;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    apiFetchWithMeta<AdminParcelListItem[]>(
      `/api/v1/admin/parcels${buildAdminParcelsQuery({
        search,
        status,
        paymentStatus,
        originBranchId,
        destinationBranchId,
        customerId,
        sort,
        page,
      })}`,
      { signal: controller.signal },
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setState({
          key: requestKey,
          loading: false,
          items: result.data,
          meta: (result.meta as unknown as AdminListMeta) ?? null,
          failure: null,
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          key: requestKey,
          loading: false,
          items: [],
          meta: null,
          failure: describeFailure(error, "Couldn't reach the server. Try again."),
        });
      });
    return () => controller.abort();
  }, [
    search,
    status,
    paymentStatus,
    originBranchId,
    destinationBranchId,
    customerId,
    sort,
    page,
    requestKey,
  ]);

  // Branch filter options (limit=100 covers every branch in one page).
  useEffect(() => {
    const controller = new AbortController();
    apiFetchWithMeta<AdminBranchListItem[]>("/api/v1/admin/branches?limit=100", {
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setBranchOptions({ loading: false, items: result.data, failed: false });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setBranchOptions({ loading: false, items: [], failed: true });
      });
    return () => controller.abort();
  }, []);

  // Detail dialog: fetched on open, cancelled when the target changes.
  const detailId = detail?.id;
  useEffect(() => {
    if (!detailId) return;
    const controller = new AbortController();
    apiFetch<AdminParcelDetail>(`/api/v1/admin/parcels/${detailId}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        setDetail((current) =>
          current && current.id === detailId
            ? { id: detailId, loading: false, data, failure: null }
            : current,
        );
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setDetail((current) =>
          current && current.id === detailId
            ? {
                id: detailId,
                loading: false,
                data: null,
                failure: describeFailure(error, "Couldn't load this parcel."),
              }
            : current,
        );
      });
    return () => controller.abort();
  }, [detailId]);

  const loading = state.key !== requestKey || state.loading;
  const { items, meta, failure } = state;

  const filtersActive = Boolean(
    search || status || paymentStatus || originBranchId || destinationBranchId || customerId,
  );

  // Any filter change resets the page; only the pager passes its own page.
  const navigate = (next: Partial<AdminParcelsParams> = {}) => {
    router.push(buildAdminParcelsHref(pathname, { ...params, page: 1, ...next }));
  };

  const clearFilters = () =>
    navigate({
      search: undefined,
      status: undefined,
      paymentStatus: undefined,
      originBranchId: undefined,
      destinationBranchId: undefined,
      customerId: undefined,
    });

  const branchesDisabled =
    branchOptions.loading || branchOptions.failed || branchOptions.items.length === 0;
  const branchOptionsLabel = (branch: AdminBranchListItem) => `${branch.branchCode} — ${branch.name}`;

  // The search box is uncontrolled: it remounts (keyed by the URL value) so
  // back/forward and Clear stay in sync without a setState-in-effect.
  const searchFieldKey = search ?? "";

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Parcels</h2>
        <p className="text-sm text-muted-foreground">
          Read-only oversight of every parcel — search, filter by status, payment or branch, and
          open full detail with history and payments. Status changes happen at the branches.
        </p>
      </div>

      {/* Filters: tracking search + status/payment/origin/destination + sort */}
      <div className="flex flex-wrap items-end gap-3">
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            const value = new FormData(event.currentTarget).get("q")?.toString().trim();
            navigate({ search: value || undefined });
          }}
          className="flex items-center gap-2"
        >
          <Input
            key={searchFieldKey}
            name="q"
            type="search"
            defaultValue={searchFieldKey}
            aria-label="Search by tracking ID"
            placeholder="Tracking ID"
            className="h-9 w-full max-w-64"
          />
          <Button type="submit" variant="outline" size="sm">
            <Search aria-hidden />
            Search
          </Button>
          {search ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => navigate({ search: undefined })}
            >
              <X aria-hidden />
              Clear
            </Button>
          ) : null}
        </form>
        <FilterSelect
          id="parcel-status-filter"
          label="Status"
          value={status ?? ""}
          allLabel="All statuses"
          options={Object.entries(PARCEL_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
          onChange={(value) => navigate({ status: value })}
        />
        <FilterSelect
          id="parcel-payment-status-filter"
          label="Payment"
          value={paymentStatus ?? ""}
          allLabel="All payment statuses"
          options={ADMIN_PARCEL_PAYMENT_STATUS_VALUES.map((value) => ({
            value,
            label: paymentStatusLabel(value),
          }))}
          onChange={(value) => navigate({ paymentStatus: value })}
        />
        {/* The two branch selects share one optional options load: on failure
            they simply disable themselves with a hint — the list still works. */}
        <div
          title={
            branchOptions.failed
              ? "Branch list unavailable — reload the page to try again."
              : undefined
          }
        >
          <FilterSelect
            id="parcel-origin-filter"
            label="Origin"
            value={originBranchId ?? ""}
            allLabel="Any origin"
            disabled={branchesDisabled}
            options={branchOptions.items.map((branch) => ({
              value: branch.id,
              label: branchOptionsLabel(branch),
            }))}
            onChange={(value) => navigate({ originBranchId: value })}
          />
        </div>
        <div
          title={
            branchOptions.failed
              ? "Branch list unavailable — reload the page to try again."
              : undefined
          }
        >
          <FilterSelect
            id="parcel-destination-filter"
            label="Destination"
            value={destinationBranchId ?? ""}
            allLabel="Any destination"
            disabled={branchesDisabled}
            options={branchOptions.items.map((branch) => ({
              value: branch.id,
              label: branchOptionsLabel(branch),
            }))}
            onChange={(value) => navigate({ destinationBranchId: value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="parcel-sort" className="text-xs text-muted-foreground">
            Sort
          </Label>
          <Select
            id="parcel-sort"
            value={sort}
            onChange={(event) => navigate({ sort: event.target.value || undefined })}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
        {filtersActive ? (
          <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
            <X aria-hidden />
            Clear filters
          </Button>
        ) : null}
      </div>

      {/* Result count (announced on filter changes) */}
      {!loading && !failure && meta && filtersActive ? (
        <p className="text-sm text-muted-foreground" role="status">
          {pageSummary(meta, "parcel")}
          {meta.total === 1 ? " matches the current filter." : " match the current filters."}
        </p>
      ) : null}

      {loading ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading parcels">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      ) : failure ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t load parcels</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{failure.message}</p>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2"
              onClick={() => setAttempt((n) => n + 1)}
            >
              Try again
            </button>
            {failure.requestId ? (
              <p className="text-xs opacity-80">Reference: {failure.requestId}</p>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : items.length === 0 ? (
        <div className="rounded-xl border bg-muted/40 p-8 text-center">
          <Package aria-hidden className="mx-auto size-6 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">No parcels match</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {filtersActive
              ? "Try a different search term or clear the filters."
              : "Booked parcels will appear here as soon as customers create them."}
          </p>
          {filtersActive ? (
            <div className="mt-4 flex justify-center">
              <Button variant="outline" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((row) => (
            <li key={row.id} className="rounded-xl border bg-card p-4 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-mono text-sm font-medium break-all">{row.trackingId}</span>
                    <span className="text-xs text-muted-foreground">
                      Booked {formatDhakaDate(row.createdAt) ?? "—"}
                    </span>
                    <ParcelStatusBadge status={row.status} />
                    <PaymentMethodBadge method={row.paymentMethod} />
                    <PaymentStatusBadge status={row.paymentStatus} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {row.origin?.name ?? "—"} → {row.destination?.name ?? "—"} · Receiver{" "}
                    {row.receiver.name} · {formatPoisha(row.totalDuePoisha)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {row.customer
                      ? `Customer ${row.customer.name} · ${row.customer.email}`
                      : "No customer account"}
                  </p>
                  {row.deliveryAttempts > 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Delivery attempts: {row.deliveryAttempts}
                    </p>
                  ) : null}
                  {row.status === "DELIVERY_FAILED" && row.lastFailureReason ? (
                    <p className="text-xs text-destructive">
                      Last attempt: {failureReasonLabel(row.lastFailureReason)}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setDetail({ id: row.id, loading: true, data: null, failure: null })
                    }
                  >
                    <Eye aria-hidden className="size-3.5" />
                    Details
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <AdminPagination
        meta={meta}
        noun="parcel"
        busy={loading}
        onPrevious={() => navigate({ page: page - 1 })}
        onNext={() => navigate({ page: page + 1 })}
      />

      {/* Read-only detail: parties, money, routing, timeline, payments */}
      <Dialog open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Parcel details</DialogTitle>
          </DialogHeader>
          {detail?.loading ? (
            <div className="space-y-2" aria-busy="true">
              <Skeleton className="h-6 w-48 rounded" />
              <Skeleton className="h-32 w-full rounded-xl" />
              <Skeleton className="h-24 w-full rounded-xl" />
            </div>
          ) : detail?.failure ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn&apos;t load this parcel</AlertTitle>
              <AlertDescription className="space-y-2">
                <p>{detail.failure.message}</p>
                {detail.failure.requestId ? (
                  <p className="text-xs opacity-80">Reference: {detail.failure.requestId}</p>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : detail?.data ? (
            <ParcelDetailBody data={detail.data} />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
