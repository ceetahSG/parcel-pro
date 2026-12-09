"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Eye,
  GitBranch,
  Power,
  Search,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { ApiClientError, apiFetch, apiFetchWithMeta } from "@/lib/api-client";
import {
  accountStatusLabel,
  buildAdminUsersHref,
  buildAdminUsersQuery,
  parseAdminUsersParams,
  type AdminBranchListItem,
  type AdminListMeta,
  type AdminParcelListItem,
  type AdminUserListItem,
} from "@/lib/admin-display";
import { formatDhakaDate, formatDhakaDateTime } from "@/lib/parcel-display";
import { roleLabel, type UserRole } from "@/lib/auth-types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ParcelStatusBadge } from "@/components/parcel/status-badges";
import { AdminPagination } from "./admin-pagination";
import { ConfirmDialog } from "./confirm-dialog";
import { FilterSelect } from "./filter-select";
import { OperatorForm, type OperatorFormFailure } from "./operator-form";

interface ListFailure {
  message: string;
  requestId?: string;
}

interface Feedback {
  tone: "success" | "error";
  message: string;
  requestId?: string;
}

const ROLE_CHIPS: Array<{ value?: UserRole; label: string }> = [
  { label: "All users" },
  { value: "CUSTOMER", label: "Customers" },
  { value: "OPERATOR", label: "Operators" },
  { value: "ADMIN", label: "Admins" },
];

const statusVariant = (status: string): "secondary" | "destructive" | "outline" => {
  if (status === "ACTIVE") return "secondary";
  if (status === "SUSPENDED") return "destructive";
  return "outline";
};

const describeFailure = (error: unknown, fallback: string): ListFailure => {
  if (error instanceof ApiClientError) {
    if (error.status === 401) return { message: "Your session has expired. Please sign in again." };
    if (error.status === 403) return { message: "You don't have permission to manage users." };
    return { message: error.message, requestId: error.requestId };
  }
  return { message: fallback };
};

const toFormFailure = (error: unknown, fallback: string): OperatorFormFailure => ({
  ...describeFailure(error, fallback),
  details: error instanceof ApiClientError ? error.details : undefined,
});

/**
 * User management (ADM-03 / ADM-04): role-scoped list with search, status
 * filter and pagination; operator creation and branch reassignment; account
 * activation/deactivation with a required reason; customer profile with
 * parcel history. Credentials are never displayed — operator passwords are
 * write-only inputs and the API never returns them.
 */
export function UsersBrowser() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { role, accountStatus, search, page } = parseAdminUsersParams(
    (name) => searchParams.get(name) ?? undefined,
  );

  const [attempt, setAttempt] = useState(0);
  const requestKey = `${role ?? ""}|${accountStatus ?? ""}|${search ?? ""}|${page}|${attempt}`;
  const [state, setState] = useState<{
    key: string;
    loading: boolean;
    items: AdminUserListItem[];
    meta: AdminListMeta | null;
    failure: ListFailure | null;
  }>({ key: requestKey, loading: true, items: [], meta: null, failure: null });

  const [branches, setBranches] = useState<AdminBranchListItem[]>([]);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const [operatorMode, setOperatorMode] = useState<"create" | "edit-branch" | null>(null);
  const [operatorTarget, setOperatorTarget] = useState<AdminUserListItem | null>(null);
  const [operatorSubmitting, setOperatorSubmitting] = useState(false);
  const [operatorFailure, setOperatorFailure] = useState<OperatorFormFailure | null>(null);

  const [statusTarget, setStatusTarget] = useState<AdminUserListItem | null>(null);
  const [statusSubmitting, setStatusSubmitting] = useState(false);
  const [statusFailure, setStatusFailure] = useState<ListFailure | null>(null);

  const [detail, setDetail] = useState<{
    id: string;
    loading: boolean;
    user: AdminUserListItem | null;
    parcels: AdminParcelListItem[] | null;
    parcelsLoading: boolean;
    failure: ListFailure | null;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    apiFetchWithMeta<AdminUserListItem[]>(
      `/api/v1/admin/users${buildAdminUsersQuery({ role, accountStatus, search, page })}`,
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
  }, [role, accountStatus, search, page, requestKey]);

  // Branch options (operator form + row labels) — independent of the list.
  useEffect(() => {
    const controller = new AbortController();
    apiFetch<AdminBranchListItem[]>("/api/v1/admin/branches?limit=100", {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setBranches(data);
      })
      .catch(() => {
        // Filters/forms degrade gracefully: the operator form explains that
        // no active branch is available.
      });
    return () => controller.abort();
  }, []);

  // Detail dialog: profile (+ parcel history for customers).
  const detailId = detail?.id;
  useEffect(() => {
    if (!detailId) return;
    const controller = new AbortController();
    apiFetch<AdminUserListItem>(`/api/v1/admin/users/${detailId}`, {
      signal: controller.signal,
    })
      .then((user) => {
        if (controller.signal.aborted) return;
        setDetail((current) =>
          current && current.id === detailId
            ? { ...current, loading: false, user, failure: null }
            : current,
        );
        if (user.role === "CUSTOMER") {
          apiFetch<AdminParcelListItem[]>(
            `/api/v1/admin/parcels?customerId=${detailId}&limit=50`,
            { signal: controller.signal },
          )
            .then((parcels) => {
              if (controller.signal.aborted) return;
              setDetail((current) =>
                current && current.id === detailId
                  ? { ...current, parcelsLoading: false, parcels }
                  : current,
              );
            })
            .catch(() => {
              if (controller.signal.aborted) return;
              setDetail((current) =>
                current && current.id === detailId
                  ? { ...current, parcelsLoading: false, parcels: [] }
                  : current,
              );
            });
        } else {
          setDetail((current) =>
            current && current.id === detailId
              ? { ...current, parcelsLoading: false, parcels: [] }
              : current,
          );
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setDetail((current) =>
          current && current.id === detailId
            ? { ...current, loading: false, failure: describeFailure(error, "Couldn't load this account.") }
            : current,
        );
      });
    return () => controller.abort();
  }, [detailId]);

  const loading = state.key !== requestKey || state.loading;
  const { items, meta, failure } = state;

  const branchName = (branchId: string | null): string => {
    if (!branchId) return "—";
    const match = branches.find((branch) => branch.id === branchId);
    return match ? `${match.branchCode} — ${match.name}` : branchId;
  };

  // Complete-state navigation: every caller passes the full filter set, so
  // `undefined` genuinely clears a filter instead of keeping the old value.
  const navigate = (next: {
    role?: string;
    accountStatus?: string;
    search?: string;
    page?: number;
  }) => {
    router.push(buildAdminUsersHref(pathname, next));
  };

  const submitOperator = async (values: {
    name?: string;
    email?: string;
    password?: string;
    phone?: string;
    employeeId?: string;
    branchId?: string;
  }) => {
    setOperatorSubmitting(true);
    setOperatorFailure(null);
    try {
      if (operatorMode === "create") {
        const created = await apiFetch<AdminUserListItem>("/api/v1/admin/operators", {
          method: "POST",
          body: JSON.stringify(values),
        });
        setFeedback({
          tone: "success",
          message: `${created.name} created as an operator${branchName(values.branchId ?? null) !== "—" ? ` at ${branchName(values.branchId ?? null)}` : ""}.`,
        });
      } else if (operatorTarget && values.branchId) {
        await apiFetch<AdminUserListItem>(`/api/v1/admin/operators/${operatorTarget.id}`, {
          method: "PATCH",
          body: JSON.stringify({ branchId: values.branchId }),
        });
        setFeedback({
          tone: "success",
          message: `${operatorTarget.name} reassigned to ${branchName(values.branchId)}.`,
        });
      }
      setOperatorMode(null);
      setOperatorTarget(null);
      setAttempt((n) => n + 1);
    } catch (error) {
      setOperatorFailure(
        toFormFailure(error, "Couldn't save the operator. Nothing was changed."),
      );
    } finally {
      setOperatorSubmitting(false);
    }
  };

  const submitStatus = async (reason?: string) => {
    if (!statusTarget) return;
    const nextStatus =
      statusTarget.accountStatus === "ACTIVE" ? "DEACTIVATED" : "ACTIVE";
    setStatusSubmitting(true);
    setStatusFailure(null);
    try {
      await apiFetch<AdminUserListItem>(`/api/v1/admin/users/${statusTarget.id}/status`, {
        method: "PATCH",
        body: JSON.stringify(
          reason ? { accountStatus: nextStatus, reason } : { accountStatus: nextStatus },
        ),
      });
      setFeedback({
        tone: "success",
        message: `${statusTarget.name} is now ${accountStatusLabel(nextStatus).toLowerCase()}${
          nextStatus === "DEACTIVATED" ? " — active sessions are revoked immediately." : "."
        }`,
      });
      setStatusTarget(null);
      setAttempt((n) => n + 1);
    } catch (error) {
      setStatusFailure(
        describeFailure(error, "Couldn't change the account status. Nothing was changed."),
      );
    } finally {
      setStatusSubmitting(false);
    }
  };

  const searchFieldKey = search ?? "";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Users</h2>
          <p className="text-sm text-muted-foreground">
            Customers, operators and admins — search, inspect and manage account status.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={() => {
            setOperatorFailure(null);
            setOperatorTarget(null);
            setOperatorMode("create");
          }}
        >
          <UserPlus aria-hidden className="size-3.5" />
          New operator
        </Button>
      </div>

      {/* Role chips */}
      <div role="group" aria-label="Filter users by role" className="flex flex-wrap gap-1.5">
        {ROLE_CHIPS.map((chip) => (
          <button
            key={chip.label}
            type="button"
            aria-pressed={(role ?? undefined) === chip.value}
            onClick={() => navigate({ role: chip.value, accountStatus, search, page: 1 })}
            className={
              (role ?? undefined) === chip.value
                ? "rounded-full border border-primary bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"
                : "rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            }
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Search + status filter */}
      <div className="flex flex-wrap items-end gap-3">
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            const value = new FormData(event.currentTarget).get("q")?.toString().trim();
            navigate({ role, accountStatus, search: value || undefined, page: 1 });
          }}
          className="flex items-center gap-2"
        >
          <Input
            key={searchFieldKey}
            name="q"
            type="search"
            defaultValue={searchFieldKey}
            aria-label="Search users"
            placeholder="Name, email, phone or employee ID"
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
              onClick={() => navigate({ role, accountStatus, search: undefined, page: 1 })}
            >
              <X aria-hidden />
              Clear
            </Button>
          ) : null}
        </form>
        <FilterSelect
          id="user-status-filter"
          label="Account status"
          value={accountStatus ?? ""}
          allLabel="Any status"
          options={[
            { value: "ACTIVE", label: accountStatusLabel("ACTIVE") },
            { value: "SUSPENDED", label: accountStatusLabel("SUSPENDED") },
            { value: "DEACTIVATED", label: accountStatusLabel("DEACTIVATED") },
          ]}
          onChange={(value) => navigate({ role, accountStatus: value, search, page: 1 })}
        />
      </div>

      {feedback ? (
        <Alert variant={feedback.tone === "error" ? "destructive" : undefined}>
          <AlertTitle>{feedback.tone === "success" ? "Update recorded" : "Update failed"}</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{feedback.message}</p>
            {feedback.requestId ? (
              <p className="text-xs opacity-80">Reference: {feedback.requestId}</p>
            ) : null}
            <button
              type="button"
              className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2"
              onClick={() => setFeedback(null)}
            >
              Dismiss
            </button>
          </AlertDescription>
        </Alert>
      ) : null}

      {loading ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading users">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      ) : failure ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t load users</AlertTitle>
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
          <Users aria-hidden className="mx-auto size-6 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">No users match</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {search || role || accountStatus
              ? "Try a different search term or clear the filters."
              : "No accounts exist yet."}
          </p>
          {search || role || accountStatus ? (
            <div className="mt-4">
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate({ page: 1 })}
              >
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
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-sm font-medium">{row.name}</span>
                    <Badge variant="outline">{roleLabel(row.role as UserRole)}</Badge>
                    <Badge variant={statusVariant(row.accountStatus)}>
                      {accountStatusLabel(row.accountStatus)}
                    </Badge>
                  </div>
                  <p className="truncate text-sm text-muted-foreground">{row.email}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.role === "OPERATOR"
                      ? `Branch: ${branchName(row.branchId)}${row.employeeId ? ` · ${row.employeeId}` : ""}`
                      : row.phone
                        ? row.phone
                        : "No phone on file"}
                    {" · joined "}
                    {formatDhakaDate(row.createdAt) ?? "—"}
                    {row.lastLoginAt ? ` · last sign-in ${formatDhakaDateTime(row.lastLoginAt) ?? "—"}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setDetail({
                        id: row.id,
                        loading: true,
                        user: null,
                        parcels: null,
                        parcelsLoading: row.role === "CUSTOMER",
                        failure: null,
                      })
                    }
                  >
                    <Eye aria-hidden className="size-3.5" />
                    Details
                  </Button>
                  {row.role === "OPERATOR" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setOperatorFailure(null);
                        setOperatorTarget(row);
                        setOperatorMode("edit-branch");
                      }}
                    >
                      <GitBranch aria-hidden className="size-3.5" />
                      Branch
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    variant={row.accountStatus === "ACTIVE" ? "destructive" : "default"}
                    onClick={() => {
                      setStatusFailure(null);
                      setStatusTarget(row);
                    }}
                  >
                    <Power aria-hidden className="size-3.5" />
                    {row.accountStatus === "ACTIVE" ? "Deactivate" : "Activate"}
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <AdminPagination
        meta={meta}
        noun="account"
        busy={loading}
        onPrevious={() => navigate({ role, accountStatus, search, page: page - 1 })}
        onNext={() => navigate({ role, accountStatus, search, page: page + 1 })}
      />

      {/* Operator create / branch reassign */}
      <Dialog
        open={operatorMode !== null}
        onOpenChange={(open) => {
          if (!open && !operatorSubmitting) {
            setOperatorMode(null);
            setOperatorTarget(null);
            setOperatorFailure(null);
          }
        }}
      >
        {operatorMode ? (
          <OperatorForm
            mode={operatorMode}
            initial={
              operatorMode === "edit-branch" && operatorTarget
                ? { name: operatorTarget.name, branchId: operatorTarget.branchId ?? undefined }
                : undefined
            }
            branches={branches}
            submitting={operatorSubmitting}
            failure={operatorFailure}
            onSubmit={(values) => void submitOperator(values)}
            onCancel={() => {
              if (!operatorSubmitting) {
                setOperatorMode(null);
                setOperatorTarget(null);
                setOperatorFailure(null);
              }
            }}
          />
        ) : null}
      </Dialog>

      {/* Activate / deactivate confirmation */}
      <ConfirmDialog
        key={statusTarget?.id ?? "none"}
        open={statusTarget !== null}
        title={
          statusTarget?.accountStatus === "ACTIVE"
            ? "Deactivate account"
            : "Activate account"
        }
        description={
          statusTarget
            ? statusTarget.accountStatus === "ACTIVE"
              ? `${statusTarget.name} (${statusTarget.email}) will lose access immediately — every active session is revoked on save.`
              : `${statusTarget.name} (${statusTarget.email}) will be able to sign in again.`
            : ""
        }
        confirmLabel={
          statusTarget?.accountStatus === "ACTIVE" ? "Deactivate" : "Activate"
        }
        destructive={statusTarget?.accountStatus === "ACTIVE"}
        reasonLabel={
          statusTarget && statusTarget.accountStatus === "ACTIVE" ? "Reason" : undefined
        }
        submitting={statusSubmitting}
        error={statusFailure?.message ?? null}
        requestId={statusFailure?.requestId}
        onConfirm={(reason) => void submitStatus(reason)}
        onOpenChange={(open) => {
          if (!open && !statusSubmitting) {
            setStatusTarget(null);
            setStatusFailure(null);
          }
        }}
      />

      {/* Profile detail + customer parcel history */}
      <Dialog open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Account details</DialogTitle>
          </DialogHeader>
          {detail?.loading ? (
            <div className="space-y-2" aria-busy="true">
              <Skeleton className="h-6 w-48 rounded" />
              <Skeleton className="h-32 w-full rounded-xl" />
            </div>
          ) : detail?.failure ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn&apos;t load this account</AlertTitle>
              <AlertDescription>{detail.failure.message}</AlertDescription>
            </Alert>
          ) : detail?.user ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">{detail.user.name}</span>
                <Badge variant="outline">{roleLabel(detail.user.role as UserRole)}</Badge>
                <Badge variant={statusVariant(detail.user.accountStatus)}>
                  {accountStatusLabel(detail.user.accountStatus)}
                </Badge>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Email</dt>
                <dd className="break-all">{detail.user.email}</dd>
                <dt className="text-muted-foreground">Phone</dt>
                <dd>{detail.user.phone ?? "—"}</dd>
                {detail.user.role === "OPERATOR" ? (
                  <>
                    <dt className="text-muted-foreground">Employee ID</dt>
                    <dd>{detail.user.employeeId ?? "—"}</dd>
                    <dt className="text-muted-foreground">Branch</dt>
                    <dd>{branchName(detail.user.branchId)}</dd>
                  </>
                ) : null}
                <dt className="text-muted-foreground">Joined</dt>
                <dd>{formatDhakaDateTime(detail.user.createdAt) ?? "—"}</dd>
                <dt className="text-muted-foreground">Last sign-in</dt>
                <dd>{detail.user.lastLoginAt ? formatDhakaDateTime(detail.user.lastLoginAt) ?? "—" : "Never"}</dd>
                <dt className="text-muted-foreground">Last status change</dt>
                <dd>
                  {detail.user.statusChangedAt
                    ? `${accountStatusLabel(
                        detail.user.accountStatus,
                      )} · ${formatDhakaDateTime(detail.user.statusChangedAt) ?? "—"}`
                    : "—"}
                </dd>
                {detail.user.statusReason ? (
                  <>
                    <dt className="text-muted-foreground">Reason</dt>
                    <dd>{detail.user.statusReason}</dd>
                  </>
                ) : null}
              </dl>

              {detail.user.role === "CUSTOMER" ? (
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Parcel history
                  </p>
                  {detail.parcelsLoading ? (
                    <div className="mt-2 space-y-2" aria-busy="true">
                      <Skeleton className="h-14 w-full rounded-lg" />
                      <Skeleton className="h-14 w-full rounded-lg" />
                    </div>
                  ) : detail.parcels && detail.parcels.length > 0 ? (
                    <ul className="mt-2 space-y-2">
                      {detail.parcels.map((parcel) => (
                        <li
                          key={parcel.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 text-sm"
                        >
                          <div className="min-w-0 space-y-1">
                            <span className="font-mono text-xs font-medium">
                              {parcel.trackingId}
                            </span>
                            <div className="flex flex-wrap items-center gap-2">
                              <ParcelStatusBadge status={parcel.status} />
                              <span className="text-xs text-muted-foreground">
                                {parcel.origin?.name ?? "—"} → {parcel.destination?.name ?? "—"}
                              </span>
                            </div>
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {formatDhakaDate(parcel.createdAt) ?? "—"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-sm text-muted-foreground">
                      This customer has no parcels yet.
                    </p>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
