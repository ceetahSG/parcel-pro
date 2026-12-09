"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Banknote, CreditCard, Eye, X } from "lucide-react";
import { ApiClientError, apiFetch, apiFetchWithMeta } from "@/lib/api-client";
import {
  ADMIN_PAYMENT_KIND_VALUES,
  ADMIN_PAYMENT_METHOD_VALUES,
  ADMIN_PAYMENT_STATUS_VALUES,
  accountStatusLabel,
  buildAdminPaymentsHref,
  buildAdminPaymentsQuery,
  formatMoney,
  isCalendarDate,
  parseAdminPaymentsParams,
  paymentKindLabel,
  paymentMethodName,
  periodLabel,
  validateAdminDateRange,
  type AdminBranchListItem,
  type AdminListMeta,
  type AdminPaymentDetail,
  type AdminPaymentListItem,
  type AdminPaymentsParams,
} from "@/lib/admin-display";
import {
  formatDhakaDateTime,
  parcelStatusLabel,
  paymentStatusLabel,
  paymentStatusTone,
} from "@/lib/parcel-display";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminPagination } from "./admin-pagination";
import { FilterSelect } from "./filter-select";
import { PeriodFilter } from "./period-filter";

interface ListFailure {
  message: string;
  requestId?: string;
}

/** `meta` of the payments list — the API echoes the effective period. */
interface PaymentsListMeta extends AdminListMeta {
  period?: { from: string | null; to: string | null };
}

const describeFailure = (error: unknown, fallback: string): ListFailure => {
  if (error instanceof ApiClientError) {
    if (error.status === 401) {
      return { message: "Your session has expired. Please sign in again." };
    }
    if (error.status === 403) {
      return { message: "You don't have permission to view payments." };
    }
    return { message: error.message, requestId: error.requestId };
  }
  return { message: fallback };
};

/** ISO instant → "6 Dec 2026, 3:00 PM" (Asia/Dhaka), or "—". */
const instant = (iso: string | null): string => (iso ? formatDhakaDateTime(iso) ?? "—" : "—");

const money = (poisha: number | null): string => (poisha === null ? "—" : formatMoney(poisha));

const humanize = (value: string): string =>
  value
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

/** Settled-or-fallback timestamp shown on every row (Dhaka time). */
const rowTimestamp = (row: AdminPaymentListItem): string =>
  instant(row.paidAt ?? row.failedAt ?? row.collectedAt ?? row.initiatedAt ?? row.createdAt);

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{children}</p>
  );
}

/**
 * Read-only payment detail (§5.15): settlement timeline, gateway
 * reconciliation fields, refund record, booking context and the append-only
 * gateway event history. The API never returns gateway credentials or raw
 * payloads, so nothing here is editable and no secret is rendered.
 */
function PaymentDetailBody({ data }: { data: AdminPaymentDetail }) {
  const { payment, events } = data;
  const refund = payment.refund;

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-xl font-semibold tabular-nums">{formatMoney(payment.amountPoisha)}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{paymentKindLabel(payment.kind)}</Badge>
          <Badge variant="outline">{paymentMethodName(payment.method)}</Badge>
          <Badge variant={paymentStatusTone(payment.status)}>
            {paymentStatusLabel(payment.status)}
          </Badge>
        </div>
        <p className="font-mono text-xs text-muted-foreground">
          {payment.transactionId ?? "—"} · attempt {payment.attemptNo}
        </p>
      </div>

      <div>
        <SectionTitle>Settlement</SectionTitle>
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Initiated</dt>
          <dd>{instant(payment.initiatedAt)}</dd>
          <dt className="text-muted-foreground">Paid</dt>
          <dd>{instant(payment.paidAt)}</dd>
          <dt className="text-muted-foreground">Failed</dt>
          <dd>{instant(payment.failedAt)}</dd>
          <dt className="text-muted-foreground">Collected</dt>
          <dd>{instant(payment.collectedAt)}</dd>
          <dt className="text-muted-foreground">Cancelled</dt>
          <dd>{instant(payment.cancelledAt)}</dd>
          <dt className="text-muted-foreground">Amount due</dt>
          <dd className="font-medium tabular-nums">{formatMoney(payment.amountDuePoisha)}</dd>
          <dt className="text-muted-foreground">Amount collected</dt>
          <dd className="font-medium tabular-nums">{money(payment.amountCollectedPoisha)}</dd>
          {payment.failureReason ? (
            <>
              <dt className="text-muted-foreground">Failure reason</dt>
              <dd>{payment.failureReason}</dd>
            </>
          ) : null}
        </dl>
      </div>

      {payment.gateway ? (
        <div>
          <SectionTitle>Gateway reconciliation</SectionTitle>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Gateway</dt>
            <dd>{payment.gateway.name}</dd>
            <dt className="text-muted-foreground">Bank transaction</dt>
            <dd className="break-all font-mono text-xs">
              {payment.gateway.bankTransactionId ?? "—"}
            </dd>
            <dt className="text-muted-foreground">Card type</dt>
            <dd>{payment.gateway.cardType ?? "—"}</dd>
            <dt className="text-muted-foreground">Card brand</dt>
            <dd>{payment.gateway.cardBrand ?? "—"}</dd>
            <dt className="text-muted-foreground">Risk level</dt>
            <dd>{payment.gateway.riskLevel ?? "—"}</dd>
            <dt className="text-muted-foreground">Gateway status</dt>
            <dd>{payment.gateway.gatewayStatus ?? "—"}</dd>
          </dl>
        </div>
      ) : null}

      {refund ? (
        <div>
          <SectionTitle>Refund</SectionTitle>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Status</dt>
            <dd>
              <Badge variant={paymentStatusTone(refund.status)}>
                {paymentStatusLabel(refund.status)}
              </Badge>
            </dd>
            <dt className="text-muted-foreground">Reference</dt>
            <dd className="break-all font-mono text-xs">{refund.reference ?? "—"}</dd>
            <dt className="text-muted-foreground">Amount</dt>
            <dd className="font-medium tabular-nums">{formatMoney(refund.amountPoisha)}</dd>
            <dt className="text-muted-foreground">Processed</dt>
            <dd>{instant(refund.processedAt)}</dd>
            {refund.note ? (
              <>
                <dt className="text-muted-foreground">Note</dt>
                <dd>{refund.note}</dd>
              </>
            ) : null}
          </dl>
        </div>
      ) : null}

      <div>
        <SectionTitle>Context</SectionTitle>
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Parcel</dt>
          <dd className="min-w-0 break-all">
            {payment.parcel ? (
              <>
                <span className="font-mono text-xs">{payment.parcel.trackingId}</span>
                {" · "}
                {parcelStatusLabel(payment.parcel.status)}
              </>
            ) : (
              "—"
            )}
          </dd>
          <dt className="text-muted-foreground">Customer</dt>
          <dd className="min-w-0 break-all">
            {payment.customer
              ? `${payment.customer.name} · ${payment.customer.email}`
              : "—"}
          </dd>
          <dt className="text-muted-foreground">Branch</dt>
          <dd className="min-w-0 break-all">
            {payment.branch ? `${payment.branch.branchCode} — ${payment.branch.name}` : "—"}
          </dd>
          <dt className="text-muted-foreground">Collected by</dt>
          <dd className="min-w-0 break-all">
            {payment.collectedBy
              ? `${payment.collectedBy.name} · ${payment.collectedBy.email}`
              : "—"}
          </dd>
        </dl>
      </div>

      <div>
        <SectionTitle>Gateway events</SectionTitle>
        {events.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No gateway events recorded for this attempt.
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {events.map((event) => (
              <li key={event.id} className="rounded-lg border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium">{event.provider}</span>
                  <span className="text-xs text-muted-foreground">
                    {humanize(event.eventType)}
                  </span>
                  <Badge variant={event.signatureValid ? "secondary" : "destructive"}>
                    {event.signatureValid ? "Signature valid" : "Signature invalid"}
                  </Badge>
                  <Badge variant="outline">{humanize(event.processingStatus)}</Badge>
                </div>
                {event.result ? (
                  <p className="mt-1.5 text-xs text-muted-foreground">Result: {event.result}</p>
                ) : null}
                {event.error ? (
                  <p className="mt-1.5 text-xs text-destructive">{event.error}</p>
                ) : null}
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Received {instant(event.receivedAt)}
                  {event.processedAt ? ` · processed ${instant(event.processedAt)}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * Payment monitoring (ADM-06): a strictly read-only list of every payment
 * attempt with kind/method/status/branch/date-range filters, pagination and
 * a detail dialog (settlement, reconciliation, refund, context, gateway
 * events). The URL is the source of truth for filters/page; nothing on this
 * screen can create, edit or refund a payment — payments are gateway-owned.
 */
export function PaymentsBrowser() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { kind, method, status, branchId, from, to, page } = parseAdminPaymentsParams(
    (name) => searchParams.get(name) ?? undefined,
  );

  // Raw URL dates — only used to explain a range the parser had to drop.
  const rawFrom = searchParams.get("from") ?? undefined;
  const rawTo = searchParams.get("to") ?? undefined;
  const droppedRangeMessage =
    rawFrom &&
    rawTo &&
    isCalendarDate(rawFrom) &&
    isCalendarDate(rawTo) &&
    from === undefined &&
    to === undefined
      ? validateAdminDateRange(rawFrom, rawTo)
      : null;

  const [attempt, setAttempt] = useState(0);
  const requestKey = `${kind ?? ""}|${method ?? ""}|${status ?? ""}|${branchId ?? ""}|${from ?? ""}|${to ?? ""}|${page}|${attempt}`;
  const [state, setState] = useState<{
    key: string;
    loading: boolean;
    items: AdminPaymentListItem[];
    meta: PaymentsListMeta | null;
    failure: ListFailure | null;
  }>({ key: requestKey, loading: true, items: [], meta: null, failure: null });

  // Branch filter options — independent of the list, so a failure here only
  // disables the select and never breaks the payments query.
  const [branches, setBranches] = useState<{
    loading: boolean;
    failed: boolean;
    items: AdminBranchListItem[];
  }>({ loading: true, failed: false, items: [] });

  const [detail, setDetail] = useState<{
    id: string;
    loading: boolean;
    data: AdminPaymentDetail | null;
    failure: ListFailure | null;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    apiFetchWithMeta<AdminPaymentListItem[]>(
      `/api/v1/admin/payments${buildAdminPaymentsQuery({ kind, method, status, branchId, from, to, page })}`,
      { signal: controller.signal },
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setState({
          key: requestKey,
          loading: false,
          items: result.data,
          meta: (result.meta as unknown as PaymentsListMeta) ?? null,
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
  }, [kind, method, status, branchId, from, to, page, requestKey]);

  // Branch options for the filter — fetched once, degrades gracefully.
  useEffect(() => {
    const controller = new AbortController();
    apiFetch<AdminBranchListItem[]>("/api/v1/admin/branches?limit=100", {
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        setBranches({ loading: false, failed: false, items: data });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setBranches({ loading: false, failed: true, items: [] });
      });
    return () => controller.abort();
  }, []);

  // Detail dialog: fetched on open, cancelled when the target changes.
  const detailId = detail?.id;
  useEffect(() => {
    if (!detailId) return;
    const controller = new AbortController();
    apiFetch<AdminPaymentDetail>(`/api/v1/admin/payments/${detailId}`, {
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
                failure: describeFailure(error, "Couldn't load this payment."),
              }
            : current,
        );
      });
    return () => controller.abort();
  }, [detailId]);

  const loading = state.key !== requestKey || state.loading;
  const { items, meta, failure } = state;

  const periodText = meta?.period ? periodLabel(meta.period) : null;
  const hasFilters = Boolean(kind || method || status || branchId || from || to);

  // Complete-state navigation: callers pass the full filter set, so an
  // `undefined` genuinely clears a filter instead of keeping the old value.
  const navigate = (next: Partial<AdminPaymentsParams>): void => {
    router.push(
      buildAdminPaymentsHref(pathname, {
        kind,
        method,
        status,
        branchId,
        from,
        to,
        page,
        ...next,
      }),
    );
  };

  const clearFilters = (): void =>
    navigate({
      kind: undefined,
      method: undefined,
      status: undefined,
      branchId: undefined,
      from: undefined,
      to: undefined,
      page: 1,
    });

  const branchSelectOptions = [
    ...branches.items.map((branch) => ({
      value: branch.id,
      label:
        branch.status === "ACTIVE"
          ? `${branch.branchCode} — ${branch.name}`
          : `${branch.branchCode} — ${branch.name} (${accountStatusLabel(branch.status)})`,
    })),
    ...(branchId && !branches.items.some((branch) => branch.id === branchId)
      ? [{ value: branchId, label: "Selected branch (not loaded)" }]
      : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Payments</h2>
          <p className="text-sm text-muted-foreground">
            Read-only monitoring of every payment attempt — gateway settlements, cash
            collections and refunds.
          </p>
        </div>
        {periodText ? (
          <div className="flex items-center gap-1.5 rounded-lg border bg-card px-3 py-1.5 text-sm text-muted-foreground shadow-xs">
            <CreditCard aria-hidden className="size-4" />
            <span>Period: {periodText}</span>
          </div>
        ) : null}
      </div>

      {/* Filters: kind / method / status / branch */}
      <div className="flex flex-wrap items-end gap-3">
        <FilterSelect
          id="payment-kind-filter"
          label="Kind"
          value={kind ?? ""}
          allLabel="All kinds"
          options={ADMIN_PAYMENT_KIND_VALUES.map((value) => ({
            value,
            label: paymentKindLabel(value),
          }))}
          onChange={(value) => navigate({ kind: value, page: 1 })}
        />
        <FilterSelect
          id="payment-method-filter"
          label="Method"
          value={method ?? ""}
          allLabel="All methods"
          options={ADMIN_PAYMENT_METHOD_VALUES.map((value) => ({
            value,
            label: paymentMethodName(value),
          }))}
          onChange={(value) => navigate({ method: value, page: 1 })}
        />
        <FilterSelect
          id="payment-status-filter"
          label="Status"
          value={status ?? ""}
          allLabel="All statuses"
          options={ADMIN_PAYMENT_STATUS_VALUES.map((value) => ({
            value,
            label: paymentStatusLabel(value),
          }))}
          onChange={(value) => navigate({ status: value, page: 1 })}
        />
        <FilterSelect
          id="payment-branch-filter"
          label="Branch"
          value={branchId ?? ""}
          allLabel="All branches"
          options={branchSelectOptions}
          disabled={branches.loading || branches.failed}
          onChange={(value) => navigate({ branchId: value, page: 1 })}
        />
        {hasFilters ? (
          <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
            <X aria-hidden />
            Clear filters
          </Button>
        ) : null}
      </div>

      {branches.failed ? (
        <p className="text-xs text-muted-foreground">
          Branch filter is unavailable right now — the list itself is unaffected.
        </p>
      ) : null}

      <PeriodFilter from={from ?? null} to={to ?? null} />

      {droppedRangeMessage ? (
        <p className="text-xs text-muted-foreground">
          {droppedRangeMessage} These dates were ignored, so no date filter is applied.
          <button
            type="button"
            className="ml-1.5 font-medium underline underline-offset-2"
            onClick={() => navigate({ from: undefined, to: undefined, page: 1 })}
          >
            Clear dates
          </button>
        </p>
      ) : null}

      {loading ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading payments">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      ) : failure ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t load payments</AlertTitle>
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
          <CreditCard aria-hidden className="mx-auto size-6 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">
            {hasFilters ? "No payments match" : "No payments recorded yet"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {hasFilters
              ? "Try a different combination of filters, or clear them to see every payment."
              : "Payments appear here as soon as a booking is paid or cash is collected at a counter."}
          </p>
          {hasFilters ? (
            <div className="mt-4">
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
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-sm font-semibold tabular-nums">
                      {formatMoney(row.amountPoisha)}
                    </span>
                    <Badge variant="outline">{paymentKindLabel(row.kind)}</Badge>
                    <Badge variant="outline">{paymentMethodName(row.method)}</Badge>
                    <Badge variant={paymentStatusTone(row.status)}>
                      {paymentStatusLabel(row.status)}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="font-mono">{row.transactionId ?? "—"}</span>
                    <span>Attempt {row.attemptNo}</span>
                    <span>{rowTimestamp(row)}</span>
                  </div>
                  {row.kind === "COD" || row.amountCollectedPoisha !== null ? (
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {row.kind === "COD" ? (
                        <span>Due {formatMoney(row.amountDuePoisha)}</span>
                      ) : null}
                      {row.amountCollectedPoisha !== null ? (
                        <span className="inline-flex items-center gap-1">
                          <Banknote aria-hidden className="size-3.5" />
                          Collected {formatMoney(row.amountCollectedPoisha)}
                        </span>
                      ) : null}
                    </p>
                  ) : null}
                  {row.parcel || row.customer || (row.kind === "COD" && row.branch) ? (
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {row.parcel ? (
                        <span>
                          Parcel <span className="font-mono">{row.parcel.trackingId}</span>
                        </span>
                      ) : null}
                      {row.customer ? <span>{row.customer.name}</span> : null}
                      {row.kind === "COD" && row.branch ? (
                        <span>
                          {row.branch.branchCode} — {row.branch.name}
                          {row.collectedBy ? ` · collected by ${row.collectedBy.name}` : ""}
                        </span>
                      ) : null}
                    </p>
                  ) : null}
                </div>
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
            </li>
          ))}
        </ul>
      )}

      <AdminPagination
        meta={meta}
        noun="payment"
        busy={loading}
        onPrevious={() => navigate({ page: page - 1 })}
        onNext={() => navigate({ page: page + 1 })}
      />

      {/* Read-only payment detail */}
      <Dialog open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Payment details</DialogTitle>
          </DialogHeader>
          {detail?.loading ? (
            <div className="space-y-2" aria-busy="true">
              <Skeleton className="h-6 w-40 rounded" />
              <Skeleton className="h-40 w-full rounded-xl" />
            </div>
          ) : detail?.failure ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn&apos;t load this payment</AlertTitle>
              <AlertDescription className="space-y-3">
                <p>{detail.failure.message}</p>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2"
                  onClick={() =>
                    setDetail({ id: detail.id, loading: true, data: null, failure: null })
                  }
                >
                  Try again
                </button>
                {detail.failure.requestId ? (
                  <p className="text-xs opacity-80">Reference: {detail.failure.requestId}</p>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : detail?.data ? (
            <PaymentDetailBody data={detail.data} />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
