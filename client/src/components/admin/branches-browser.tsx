"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Building2, Pencil, Plus, Power, Eye, Search, X } from "lucide-react";
import { ApiClientError, apiFetch, apiFetchWithMeta } from "@/lib/api-client";
import {
  buildAdminBranchesHref,
  buildAdminBranchesQuery,
  branchStatusLabel,
  parseAdminBranchesParams,
  type AdminBranchDetail,
  type AdminBranchInput,
  type AdminBranchListItem,
  type AdminListMeta,
} from "@/lib/admin-display";
import { formatDhakaDate } from "@/lib/parcel-display";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminPagination } from "./admin-pagination";
import { BranchForm, type BranchFormFailure } from "./branch-form";
import { ConfirmDialog } from "./confirm-dialog";
import { FilterSelect } from "./filter-select";

interface ListFailure {
  message: string;
  requestId?: string;
}

interface Feedback {
  tone: "success" | "error";
  message: string;
  requestId?: string;
}

const describeFailure = (error: unknown, fallback: string): ListFailure => {
  if (error instanceof ApiClientError) {
    if (error.status === 401) {
      return { message: "Your session has expired. Please sign in again." };
    }
    if (error.status === 403) {
      return { message: "You don't have permission to manage branches." };
    }
    return { message: error.message, requestId: error.requestId };
  }
  return { message: fallback };
};

const toFormFailure = (error: unknown, fallback: string): BranchFormFailure => {
  const described = describeFailure(error, fallback);
  return {
    ...described,
    details: error instanceof ApiClientError ? error.details : undefined,
  };
};

const statusVariant = (status: string): "secondary" | "outline" =>
  status === "ACTIVE" ? "secondary" : "outline";

/**
 * Branch management (ADM-02): list with search/status filter/pagination,
 * create, edit, activate/deactivate and a detail dialog with operational
 * stats. The URL is the source of truth for filters/page; every mutation
 * is a confirmation away and reports the API's own outcome.
 */
export function BranchesBrowser() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { search, status, page } = parseAdminBranchesParams(
    (name) => searchParams.get(name) ?? undefined,
  );

  const [attempt, setAttempt] = useState(0);
  const requestKey = `${search ?? ""}|${status ?? ""}|${page}|${attempt}`;
  const [state, setState] = useState<{
    key: string;
    loading: boolean;
    items: AdminBranchListItem[];
    meta: AdminListMeta | null;
    failure: ListFailure | null;
  }>({ key: requestKey, loading: true, items: [], meta: null, failure: null });

  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [formMode, setFormMode] = useState<"create" | "edit" | null>(null);
  const [editing, setEditing] = useState<AdminBranchListItem | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formFailure, setFormFailure] = useState<BranchFormFailure | null>(null);

  const [statusTarget, setStatusTarget] = useState<AdminBranchListItem | null>(null);
  const [statusSubmitting, setStatusSubmitting] = useState(false);
  const [statusFailure, setStatusFailure] = useState<ListFailure | null>(null);

  const [detail, setDetail] = useState<{
    id: string;
    loading: boolean;
    data: AdminBranchDetail | null;
    failure: ListFailure | null;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    apiFetchWithMeta<AdminBranchListItem[]>(
      `/api/v1/admin/branches${buildAdminBranchesQuery({ search, status, page })}`,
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
  }, [search, status, page, requestKey]);

  // Detail dialog: fetched on open, cancelled when the target changes.
  const detailId = detail?.id;
  useEffect(() => {
    if (!detailId) return;
    const controller = new AbortController();
    apiFetch<AdminBranchDetail>(`/api/v1/admin/branches/${detailId}`, {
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
                failure: describeFailure(error, "Couldn't load this branch."),
              }
            : current,
        );
      });
    return () => controller.abort();
  }, [detailId]);

  const loading = state.key !== requestKey || state.loading;
  const { items, meta, failure } = state;

  // Complete-state navigation: every caller passes the full filter set, so
  // `undefined` genuinely clears a filter instead of keeping the old value.
  const navigate = (next: {
    search?: string;
    status?: string;
    page?: number;
  }) => {
    router.push(buildAdminBranchesHref(pathname, next));
  };

  const openCreate = () => {
    setFormFailure(null);
    setEditing(null);
    setFormMode("create");
  };

  const openEdit = (row: AdminBranchListItem) => {
    setFormFailure(null);
    setEditing(row);
    setFormMode("edit");
  };

  const submitForm = async (values: Partial<AdminBranchInput>) => {
    setFormSubmitting(true);
    setFormFailure(null);
    try {
      if (formMode === "create") {
        const created = await apiFetch<AdminBranchListItem>(
          "/api/v1/admin/branches",
          { method: "POST", body: JSON.stringify(values) },
        );
        setFormMode(null);
        setFeedback({
          tone: "success",
          message: `${created.branchCode} — ${created.name} created and active.`,
        });
      } else if (editing) {
        // PATCH is partial: send only what actually changed.
        const patch = Object.fromEntries(
          Object.entries(values).filter(
            ([key, value]) =>
              String(value) !== String(editing[key as keyof AdminBranchListItem] ?? ""),
          ),
        ) as Partial<AdminBranchInput>;
        if (Object.keys(patch).length === 0) {
          setFormFailure({ message: "No changes to save." });
          return;
        }
        await apiFetch<AdminBranchListItem>(`/api/v1/admin/branches/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(patch),
        });
        setFormMode(null);
        setFeedback({ tone: "success", message: `${editing.branchCode} — changes saved.` });
      }
      setAttempt((n) => n + 1);
    } catch (error) {
      setFormFailure(toFormFailure(error, "Couldn't save the branch. Nothing was changed."));
    } finally {
      setFormSubmitting(false);
    }
  };

  const submitStatus = async () => {
    if (!statusTarget) return;
    const nextStatus = statusTarget.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    setStatusSubmitting(true);
    setStatusFailure(null);
    try {
      await apiFetch<AdminBranchListItem>(`/api/v1/admin/branches/${statusTarget.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setFeedback({
        tone: "success",
        message: `${statusTarget.branchCode} is now ${branchStatusLabel(nextStatus).toLowerCase()}.`,
      });
      setStatusTarget(null);
      setAttempt((n) => n + 1);
    } catch (error) {
      setStatusFailure(
        describeFailure(error, "Couldn't change the branch status. Nothing was changed."),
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
          <h2 className="text-lg font-semibold">Branches</h2>
          <p className="text-sm text-muted-foreground">
            Create, edit and activate the branches bookings and operators are scoped to.
          </p>
        </div>
        <Button type="button" size="sm" onClick={openCreate}>
          <Plus aria-hidden className="size-3.5" />
          New branch
        </Button>
      </div>

      {/* Filters: search + status */}
      <div className="flex flex-wrap items-end gap-3">
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            const value = new FormData(event.currentTarget).get("q")?.toString().trim();
            navigate({ search: value || undefined, status, page: 1 });
          }}
          className="flex items-center gap-2"
        >
          <Input
            key={searchFieldKey}
            name="q"
            type="search"
            defaultValue={searchFieldKey}
            aria-label="Search branches"
            placeholder="Code, name or district"
            className="h-9 w-full max-w-64"
          />
          <Button type="submit" variant="outline" size="sm">
            <Search aria-hidden />
            Search
          </Button>
          {search ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => navigate({ search: undefined, status, page: 1 })}>
              <X aria-hidden />
              Clear
            </Button>
          ) : null}
        </form>
        <FilterSelect
          id="branch-status-filter"
          label="Status"
          value={status ?? ""}
          allLabel="All statuses"
          options={[
            { value: "ACTIVE", label: branchStatusLabel("ACTIVE") },
            { value: "INACTIVE", label: branchStatusLabel("INACTIVE") },
          ]}
          onChange={(value) => navigate({ search, status: value, page: 1 })}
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
        <div className="space-y-2" aria-busy="true" aria-label="Loading branches">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      ) : failure ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t load branches</AlertTitle>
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
          <Building2 aria-hidden className="mx-auto size-6 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">No branches match</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {search || status
              ? "Try a different search term or clear the filters."
              : "Create the first branch to start booking parcels."}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {search || status ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate({ search: undefined, status: undefined, page: 1 })}
              >
                Clear filters
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={openCreate}>
              <Plus aria-hidden className="size-3.5" />
              New branch
            </Button>
          </div>
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((row) => (
            <li key={row.id} className="rounded-xl border bg-card p-4 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-mono text-sm font-medium">{row.branchCode}</span>
                    <span className="text-sm font-medium">{row.name}</span>
                    <Badge variant={statusVariant(row.status)}>
                      {branchStatusLabel(row.status)}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {row.area}, {row.district} · {row.phone}
                  </p>
                  <p className="text-xs text-muted-foreground">{row.addressLine}</p>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setDetail({ id: row.id, loading: true, data: null, failure: null })}
                  >
                    <Eye aria-hidden className="size-3.5" />
                    Details
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => openEdit(row)}>
                    <Pencil aria-hidden className="size-3.5" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={row.status === "ACTIVE" ? "destructive" : "default"}
                    onClick={() => {
                      setStatusFailure(null);
                      setStatusTarget(row);
                    }}
                  >
                    <Power aria-hidden className="size-3.5" />
                    {row.status === "ACTIVE" ? "Deactivate" : "Activate"}
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <AdminPagination
        meta={meta}
        noun="branch"
        busy={loading}
        onPrevious={() => navigate({ search, status, page: page - 1 })}
        onNext={() => navigate({ search, status, page: page + 1 })}
      />

      {/* Create / edit */}
      <Dialog
        open={formMode !== null}
        onOpenChange={(open) => {
          if (!open && !formSubmitting) {
            setFormMode(null);
            setFormFailure(null);
          }
        }}
      >
        {formMode ? (
          <BranchForm
            mode={formMode}
            initial={
              formMode === "edit" && editing
                ? {
                    branchCode: editing.branchCode,
                    name: editing.name,
                    addressLine: editing.addressLine,
                    district: editing.district,
                    area: editing.area,
                    phone: editing.phone,
                  }
                : {}
            }
            submitting={formSubmitting}
            failure={formFailure}
            onSubmit={(values) => void submitForm(values)}
            onCancel={() => {
              if (!formSubmitting) {
                setFormMode(null);
                setFormFailure(null);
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
          statusTarget?.status === "ACTIVE" ? "Deactivate branch" : "Activate branch"
        }
        description={
          statusTarget
            ? statusTarget.status === "ACTIVE"
              ? `${statusTarget.branchCode} — ${statusTarget.name} will stop accepting new bookings and operator assignments. Existing parcels keep their history.`
              : `${statusTarget.branchCode} — ${statusTarget.name} will become available for bookings and operator assignment again.`
            : ""
        }
        confirmLabel={
          statusTarget?.status === "ACTIVE" ? "Deactivate" : "Activate"
        }
        destructive={statusTarget?.status === "ACTIVE"}
        submitting={statusSubmitting}
        error={statusFailure?.message ?? null}
        requestId={statusFailure?.requestId}
        onConfirm={() => void submitStatus()}
        onOpenChange={(open) => {
          if (!open && !statusSubmitting) {
            setStatusTarget(null);
            setStatusFailure(null);
          }
        }}
      />

      {/* Detail with operational stats */}
      <Dialog open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Branch details</DialogTitle>
          </DialogHeader>
          {detail?.loading ? (
            <div className="space-y-2" aria-busy="true">
              <Skeleton className="h-6 w-40 rounded" />
              <Skeleton className="h-24 w-full rounded-xl" />
            </div>
          ) : detail?.failure ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn&apos;t load this branch</AlertTitle>
              <AlertDescription>{detail.failure.message}</AlertDescription>
            </Alert>
          ) : detail?.data ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-medium">
                  {detail.data.branch.branchCode}
                </span>
                <span className="text-sm font-semibold">{detail.data.branch.name}</span>
                <Badge variant={statusVariant(detail.data.branch.status)}>
                  {branchStatusLabel(detail.data.branch.status)}
                </Badge>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Address</dt>
                <dd>
                  {detail.data.branch.addressLine}, {detail.data.branch.area},{" "}
                  {detail.data.branch.district}
                </dd>
                <dt className="text-muted-foreground">Phone</dt>
                <dd>{detail.data.branch.phone}</dd>
                <dt className="text-muted-foreground">Created</dt>
                <dd>{formatDhakaDate(detail.data.branch.createdAt) ?? "—"}</dd>
                <dt className="text-muted-foreground">Operators assigned</dt>
                <dd className="font-medium tabular-nums">{detail.data.stats.operators}</dd>
                <dt className="text-muted-foreground">Parcels (origin or destination)</dt>
                <dd className="font-medium tabular-nums">
                  {detail.data.stats.parcels.total}
                </dd>
              </dl>
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Parcel status mix
                </p>
                <ul className="mt-2 space-y-1.5">
                  {detail.data.stats.parcels.byStatus.length === 0 ? (
                    <li className="text-sm text-muted-foreground">
                      No parcels have used this branch yet.
                    </li>
                  ) : (
                    detail.data.stats.parcels.byStatus.map((row) => (
                      <li
                        key={row.status}
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <Badge variant="outline">{row.status.replace(/_/g, " ")}</Badge>
                        <span className="font-medium tabular-nums">{row.count}</span>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
