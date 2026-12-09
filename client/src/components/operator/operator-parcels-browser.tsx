"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  PackageOpen,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { ApiClientError, apiFetch, apiFetchWithMeta } from "@/lib/api-client";
import { formatPoisha } from "@/lib/booking";
import {
  OPERATOR_LIST_VIEWS,
  OPERATOR_VIEW_HINTS,
  OPERATOR_VIEW_LABELS,
  buildOperatorParcelsHref,
  buildOperatorParcelsQuery,
  formatWeightGrams,
  knownOperatorActions,
  operatorActionLabel,
  operatorRowActions,
  operatorViewLabel,
  parseOperatorSearchParams,
  type OperatorAction,
  type OperatorActionResult,
  type OperatorListItem,
  type OperatorListMeta,
  type OperatorListView,
} from "@/lib/operator-display";
import { failureReasonLabel, formatDhakaDate } from "@/lib/parcel-display";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ParcelStatusBadge,
  PaymentMethodBadge,
} from "@/components/parcel/status-badges";
import { OperatorActionDialog, type OperatorActionBody } from "./operator-action-dialog";
import { cn } from "cn";

interface ListFailure {
  message: string;
  requestId?: string;
}

interface Feedback {
  tone: "success" | "error";
  message: string;
  requestId?: string;
}

interface CodCollectionResult {
  paymentId: string;
  amountDuePoisha: number;
  amountCollectedPoisha: number;
}

const describeListFailure = (error: unknown): ListFailure => {
  if (error instanceof ApiClientError) {
    if (error.status === 401) {
      return { message: "Your session has expired. Please sign in again." };
    }
    if (error.status === 403) {
      return {
        message:
          "Your branch access is unavailable, so branch parcels can't be shown.",
      };
    }
    return { message: error.message, requestId: error.requestId };
  }
  return {
    message: "Couldn't reach the server. Check your connection and try again.",
  };
};

const describeActionFailure = (error: unknown): ListFailure => {
  if (error instanceof ApiClientError) {
    if (error.status === 401) {
      return { message: "Your session has expired. Please sign in again." };
    }
    if (error.status === 404) {
      return { message: "This parcel is no longer part of your branch's work." };
    }
    return { message: error.message, requestId: error.requestId };
  }
  return {
    message: "Couldn't reach the server. The update was not recorded — try again.",
  };
};

/**
 * Branch parcel queue: the seven documented views (§5.9 + §13.2), tracking-ID
 * search, pagination and the six transition actions (§5.10). The URL is the
 * source of truth for view/page/search; the API derives the branch scope from
 * the session, so no branch id ever appears in this URL. Action eligibility
 * comes from the server's `availableActions` — buttons are only enabled when
 * the API says the transition applies right now.
 */
export function OperatorParcelsBrowser() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { view, page, search } = parseOperatorSearchParams(
    (name) => searchParams.get(name) ?? undefined,
  );

  const [attempt, setAttempt] = useState(0);
  // State is keyed to the request: when view/page/search/attempt change the
  // key no longer matches, so the UI shows loading until the effect's async
  // callback commits the new result (no sync setState inside the effect).
  const requestKey = `${view}|${page}|${search ?? ""}|${attempt}`;
  const [state, setState] = useState<{
    key: string;
    loading: boolean;
    items: OperatorListItem[];
    meta: OperatorListMeta | null;
    failure: ListFailure | null;
  }>({
    key: requestKey,
    loading: true,
    items: [],
    meta: null,
    failure: null,
  });

  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [pending, setPending] = useState<{
    row: OperatorListItem;
    action: OperatorAction;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [dialogRequestId, setDialogRequestId] = useState<string | undefined>();

  useEffect(() => {
    const controller = new AbortController();

    apiFetchWithMeta<OperatorListItem[]>(
      `/api/v1/operator/parcels${buildOperatorParcelsQuery({ view, page, search })}`,
      { signal: controller.signal },
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setState({
          key: requestKey,
          loading: false,
          items: result.data,
          meta: (result.meta as unknown as OperatorListMeta) ?? null,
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
          failure: describeListFailure(error),
        });
      });

    return () => controller.abort();
  }, [view, page, search, requestKey]);

  const loading = state.key !== requestKey || state.loading;
  const { items, meta, failure } = state;

  const navigate = (next: {
    view?: OperatorListView;
    page?: number;
    search?: string;
  }) => {
    router.push(
      buildOperatorParcelsHref(pathname, {
        view: next.view ?? view,
        page: next.page,
        search: next.search,
      }),
    );
  };

  const openAction = (row: OperatorListItem, action: OperatorAction) => {
    setDialogError(null);
    setDialogRequestId(undefined);
    setFeedback(null);
    setPending({ row, action });
  };

  const submitAction = async (body: OperatorActionBody) => {
    if (!pending) return;
    const { row, action } = pending;
    setSubmitting(true);
    setDialogError(null);
    try {
      if (action === "collect-cod") {
        const result = await apiFetch<CodCollectionResult>(
          `/api/v1/operator/parcels/${row.id}/cod-collection`,
          {
            method: "POST",
            body: JSON.stringify({
              collectedAmountPoisha: body.collectedAmountPoisha,
            }),
          },
        );
        setPending(null);
        setFeedback({
          tone: "success",
          message: `${row.trackingId} — ${formatPoisha(result.amountCollectedPoisha)} collected; ${formatPoisha(Math.max(0, result.amountCollectedPoisha - result.amountDuePoisha))} change recorded.`,
        });
        setAttempt((n) => n + 1);
        return;
      }

      const result = await apiFetch<OperatorActionResult>(
        `/api/v1/operator/parcels/${row.id}/${action}`,
        { method: "POST", body: JSON.stringify(body) },
      );
      setPending(null);
      setFeedback({
        tone: "success",
        message: `${result.parcel.trackingId} — ${operatorActionLabel(action)} recorded.`,
      });
      setAttempt((n) => n + 1);
    } catch (error) {
      const described = describeActionFailure(error);
      setDialogError(described.message);
      setDialogRequestId(described.requestId);
      // A 409 means someone (or a racing request) moved the parcel: refresh
      // the list so button eligibility matches the server again.
      if (error instanceof ApiClientError && error.status === 409) {
        setAttempt((n) => n + 1);
      }
    } finally {
      setSubmitting(false);
    }
  };

  // The search box is uncontrolled: it remounts (keyed by the URL value) when
  // the URL search changes, so back/forward and Clear stay in sync without a
  // setState-in-effect. The current value is read from the form on submit.
  const searchFieldKey = search ?? "";

  return (
    <div className="space-y-4">
      {/* View chips — the seven branch-scoped lists */}
      <div
        role="group"
        aria-label="Filter parcels by branch view"
        className="flex flex-wrap gap-1.5"
      >
        {OPERATOR_LIST_VIEWS.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={view === name}
            onClick={() => navigate({ view: name, page: 1, search })}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              view === name
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {OPERATOR_VIEW_LABELS[name]}
          </button>
        ))}
      </div>

      {/* Tracking-ID search (scoped to the active view) */}
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          const value = new FormData(event.currentTarget)
            .get("q")
            ?.toString()
            .trim();
          navigate({ page: 1, search: value || undefined });
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <Input
          key={searchFieldKey}
          name="q"
          type="search"
          defaultValue={searchFieldKey}
          aria-label="Search by tracking ID"
          placeholder="Search tracking ID"
          className="h-8 w-full max-w-64"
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
            onClick={() => navigate({ page: 1 })}
          >
            <X aria-hidden />
            Clear
          </Button>
        ) : null}
      </form>

      {/* Action feedback (success, or a failure surfaced outside the dialog) */}
      {feedback ? (
        <Alert variant={feedback.tone === "error" ? "destructive" : undefined}>
          <AlertTitle>
            {feedback.tone === "success" ? "Update recorded" : "Update failed"}
          </AlertTitle>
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
        <div
          className="space-y-2"
          aria-busy="true"
          aria-label="Loading branch parcels"
        >
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      ) : failure ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t load branch parcels</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{failure.message}</p>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2"
              onClick={() => setAttempt((n) => n + 1)}
            >
              <RefreshCw aria-hidden className="size-3.5" />
              Try again
            </button>
            {failure.requestId ? (
              <p className="text-xs opacity-80">Reference: {failure.requestId}</p>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : items.length === 0 ? (
        <div className="rounded-xl border bg-muted/40 p-8 text-center">
          <PackageOpen
            aria-hidden
            className="mx-auto size-6 text-muted-foreground"
          />
          <p className="mt-3 text-sm font-medium">
            {operatorViewLabel(view)} is empty
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {search
              ? `No parcel matches “${search}” in this view.`
              : OPERATOR_VIEW_HINTS[view]}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {search ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate({ page: 1 })}
              >
                Clear search
              </Button>
            ) : null}
            <Link
              href="/operator"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Back to dashboard
            </Link>
          </div>
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => {
            const available = knownOperatorActions(item.availableActions);
            const actions = operatorRowActions(item);
            const origin = item.origin?.name ?? "—";
            const destination = item.destination?.name ?? "—";
            const destinationDistrict = item.destination?.district
              ? ` · ${item.destination.district}`
              : "";

            return (
              <li key={item.id} className="rounded-xl border bg-card p-4 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-mono text-sm font-medium break-all">
                        {item.trackingId}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Booked {formatDhakaDate(item.createdAt) ?? "—"}
                      </span>
                      <ParcelStatusBadge status={item.status} />
                      <PaymentMethodBadge method={item.paymentMethod} />
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {origin} → {destination}
                      {destinationDistrict} · {formatWeightGrams(item.weightGrams)}
                      {item.paymentMethod === "COD"
                        ? ` · COD due ${formatPoisha(item.totalDuePoisha)}`
                        : ""}
                      {item.deliveryAttempts > 0
                        ? ` · attempt ${item.deliveryAttempts}`
                        : ""}
                    </p>
                    {item.status === "DELIVERY_FAILED" &&
                    item.lastFailureReason ? (
                      <p className="text-xs text-destructive">
                        Last attempt: {failureReasonLabel(item.lastFailureReason)}
                      </p>
                    ) : null}
                  </div>

                  {actions.length > 0 ? (
                    <div className="flex shrink-0 flex-wrap justify-end gap-2">
                      {actions.map((action) => {
                        const enabled = available.includes(action);
                        return (
                          <Button
                            key={action}
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!enabled}
                            title={
                              enabled
                                ? undefined
                                : "Not available for this parcel right now"
                            }
                            onClick={() => openAction(item, action)}
                          >
                            {operatorActionLabel(action)}
                          </Button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Pagination */}
      {!loading && !failure && meta && meta.total > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            Page {meta.page} of {meta.totalPages} · {meta.total}{" "}
            {meta.total === 1 ? "parcel" : "parcels"} ·{" "}
            {OPERATOR_VIEW_LABELS[view]}
            {search ? ` · “${search}”` : ""}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => navigate({ page: page - 1, search })}
            >
              <ChevronLeft aria-hidden className="size-3.5" />
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= meta.totalPages}
              onClick={() => navigate({ page: page + 1, search })}
            >
              Next
              <ChevronRight aria-hidden className="size-3.5" />
            </Button>
          </div>
        </div>
      ) : null}

      <OperatorActionDialog
        key={`${pending?.row.id ?? "none"}-${pending?.action ?? "none"}`}
        row={pending?.row ?? null}
        action={pending?.action ?? null}
        submitting={submitting}
        error={dialogError}
        requestId={dialogRequestId}
        onOpenChange={(open) => {
          if (!open) {
            setPending(null);
            setDialogError(null);
            setDialogRequestId(undefined);
          }
        }}
        onSubmit={(body) => {
          void submitAction(body);
        }}
      />
    </div>
  );
}
