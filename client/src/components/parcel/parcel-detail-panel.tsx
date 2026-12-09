"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Calendar,
  MapPin,
  Package,
  RefreshCw,
  Truck,
} from "lucide-react";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { formatPoisha } from "@/lib/booking";
import { Button } from "@/components/ui/button";
import {
  formatDhakaDate,
  formatDhakaDateTime,
  type ParcelDetail,
  type TrackingTimeline,
} from "@/lib/parcel-display";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ParcelStatusBadge,
  PaymentMethodBadge,
  PaymentStatusBadge,
} from "@/components/parcel/status-badges";
import { TrackingTimeline as Timeline } from "@/components/parcel/tracking-timeline";
import { cn } from "cn";

interface FetchFailure {
  message: string;
  requestId?: string;
  notFound: boolean;
}

const describeFailure = (error: unknown): FetchFailure => {
  if (error instanceof ApiClientError) {
    if (error.status === 404) {
      return {
        message:
          "This parcel doesn't exist, or it isn't on your account.",
        notFound: true,
        requestId: error.requestId,
      };
    }
    if (error.status === 401) {
      return {
        message: "Your session has expired. Please sign in again.",
        notFound: false,
        requestId: error.requestId,
      };
    }
    if (error.status === 403) {
      return {
        message: "Your account is not active, so this parcel can't be shown.",
        notFound: false,
        requestId: error.requestId,
      };
    }
    return {
      message: error.message,
      notFound: false,
      requestId: error.requestId,
    };
  }
  return {
    message: "Couldn't reach the server. Check your connection and try again.",
    notFound: false,
  };
};

function DetailRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "text-sm break-words",
          mono && "font-mono",
          value === "—" && "text-muted-foreground",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function PartyCard({
  title,
  party,
}: {
  title: string;
  party: ParcelDetail["sender"];
}) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        <p className="font-medium">{party.name}</p>
        <p className="text-muted-foreground">{party.phone}</p>
        <p className="text-muted-foreground">
          {party.addressLine}
          {party.area ? `, ${party.area}` : ""}
        </p>
        <p className="text-muted-foreground">
          {[party.district, party.division].filter(Boolean).join(", ")}
        </p>
      </CardContent>
    </Card>
  );
}

function BranchBlock({
  label,
  branch,
}: {
  label: string;
  branch: ParcelDetail["originBranch"];
}) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <MapPin aria-hidden className="size-3.5" />
        {label}
      </p>
      {branch ? (
        <div className="mt-1 space-y-0.5">
          <p className="text-sm font-medium">{branch.name}</p>
          <p className="text-sm text-muted-foreground">
            {[branch.area, branch.district].filter(Boolean).join(", ")}
          </p>
          <p className="text-xs text-muted-foreground">Code {branch.code}</p>
        </div>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">—</p>
      )}
    </div>
  );
}

/**
 * Owner-only parcel detail + tracking timeline. Both endpoints are
 * customer-scoped on the server; this component only renders what the API
 * returns and never derives status, price or events locally.
 */
export function ParcelDetailPanel({ id }: { id: string }) {
  const [attempt, setAttempt] = useState(0);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState<number | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setCurrentTime(Date.now()), 0);
    return () => window.clearTimeout(timer);
  }, []);
  // State is keyed to the request: while the key doesn't match the current
  // id/attempt the panel shows loading, and the effect's async callback
  // commits the result — no sync setState inside the effect body.
  const requestKey = `${id}|${attempt}`;
  const [state, setState] = useState<{
    key: string;
    loading: boolean;
    detail: ParcelDetail | null;
    timeline: TrackingTimeline | null;
    detailFailure: FetchFailure | null;
    timelineFailure: FetchFailure | null;
  }>({
    key: requestKey,
    loading: true,
    detail: null,
    timeline: null,
    detailFailure: null,
    timelineFailure: null,
  });

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  const startPayment = async () => {
    setPaymentSubmitting(true);
    setPaymentError(null);
    try {
      const result = await apiFetch<{ gatewayUrl: string | null }>(
        `/api/v1/parcels/${id}/payments`,
        {
          method: "POST",
          headers: { "Idempotency-Key": crypto.randomUUID() },
          body: JSON.stringify({}),
        },
      );
      if (!result.gatewayUrl) {
        throw new Error("The payment page was not returned. Please try again.");
      }
      window.location.assign(result.gatewayUrl);
    } catch (error) {
      setPaymentError(
        error instanceof ApiClientError
          ? error.message
          : error instanceof Error
            ? error.message
            : "Could not start payment. Please try again.",
      );
      reload();
    } finally {
      setPaymentSubmitting(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();

    void Promise.allSettled([
      apiFetch<ParcelDetail>(`/api/v1/parcels/${id}`, {
        signal: controller.signal,
      }),
      apiFetch<TrackingTimeline>(`/api/v1/parcels/${id}/tracking`, {
        signal: controller.signal,
      }),
    ]).then(([detailResult, timelineResult]) => {
      if (controller.signal.aborted) return;
      setState({
        key: requestKey,
        loading: false,
        detail: detailResult.status === "fulfilled" ? detailResult.value : null,
        timeline:
          timelineResult.status === "fulfilled" ? timelineResult.value : null,
        detailFailure:
          detailResult.status === "fulfilled"
            ? null
            : describeFailure(detailResult.reason),
        timelineFailure:
          timelineResult.status === "fulfilled"
            ? null
            : describeFailure(timelineResult.reason),
      });
    });

    return () => controller.abort();
  }, [id, requestKey]);

  const loading = state.key !== requestKey || state.loading;
  const { detail, timeline, detailFailure, timelineFailure } = state;

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full rounded-xl" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (detailFailure && !detail) {
    return (
      <div className="space-y-4">
        <Alert variant="destructive">
          <AlertTitle>
            {detailFailure.notFound ? "Parcel not found" : "Couldn't load parcel"}
          </AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{detailFailure.message}</p>
            <div className="flex flex-wrap items-center gap-4">
              {!detailFailure.notFound && (
                <button
                  type="button"
                  className="font-medium underline underline-offset-2"
                  onClick={reload}
                >
                  Try again
                </button>
              )}
              <Link
                href="/customer/book"
                className="font-medium underline underline-offset-2"
              >
                Book a new parcel
              </Link>
            </div>
            {detailFailure.requestId && (
              <p className="text-xs opacity-80">
                Reference: {detailFailure.requestId}
              </p>
            )}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (!detail) return null;

  const bookingDate = formatDhakaDate(detail.createdAt) ?? "—";
  const statusUpdated = formatDhakaDateTime(detail.statusUpdatedAt) ?? "—";
  const estimated = detail.estimatedDeliveryDate
    ? (formatDhakaDate(detail.estimatedDeliveryDate) ?? "—")
    : "—";
  const weightLabel = `${detail.weightGrams.toLocaleString()} g (${(
    detail.weightGrams / 1000
  ).toLocaleString()} kg)`;
  const canPay =
    detail.paymentMethod === "PREPAID" &&
    !["PAID", "REFUND_PENDING", "REFUNDED"].includes(detail.paymentStatus) &&
    detail.status !== "CANCELLED";
  const pendingAttemptIsStale =
    detail.latestPayment !== null &&
    ["INITIATED", "PENDING"].includes(detail.latestPayment.status) &&
    detail.latestPayment.initiatedAt !== null &&
    Number.isFinite(Date.parse(detail.latestPayment.initiatedAt)) &&
    currentTime !== null &&
    currentTime - Date.parse(detail.latestPayment.initiatedAt) >= 24 * 60 * 60 * 1000;
  const latestPaymentLabel = pendingAttemptIsStale
    ? "Stale pending attempt (24+ hours; retained for reconciliation)"
    : detail.latestPayment
      ? {
        INITIATED: "Payment session starting",
        PENDING: "Awaiting gateway confirmation",
        PAID: "Payment successful",
        FAILED: "Payment failed",
        CANCELLED: "Payment cancelled",
      }[detail.latestPayment.status] ?? detail.latestPayment.status
      : "No payment attempt yet";

  return (
    <div className="space-y-4">
      {/* Header: identity + current state */}
      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Package aria-hidden className="size-3.5" />
                Tracking ID
              </p>
              <p className="mt-1 font-mono text-lg font-semibold break-all sm:text-xl">
                {detail.trackingId}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ParcelStatusBadge status={detail.status} />
              <PaymentStatusBadge status={detail.paymentStatus} />
              <PaymentMethodBadge method={detail.paymentMethod} />
            </div>
          </div>
          <Separator />
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <DetailRow label="Booked on" value={bookingDate} />
            <DetailRow label="Last updated" value={statusUpdated} />
            <DetailRow label="Estimated delivery" value={estimated} />
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Payment</CardTitle>
          <CardDescription>
            {detail.paymentMethod === "COD"
              ? "Cash is collected by the destination-branch operator at delivery."
              : "Online payment is processed securely by SSLCommerz."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <dl className="grid grid-cols-2 gap-4">
            <DetailRow
              label="Method"
              value={detail.paymentMethod === "COD" ? "Cash on delivery" : "Prepaid"}
            />
            <DetailRow
              label={detail.paymentMethod === "COD" ? "COD amount due" : "Amount to pay"}
              value={formatPoisha(
                detail.paymentMethod === "COD"
                  ? detail.totalDuePoisha
                  : detail.deliveryFeePoisha,
              )}
            />
            {detail.paymentMethod === "PREPAID" ? (
              <DetailRow
                label="Latest attempt"
                value={
                  detail.latestPayment
                    ? `${latestPaymentLabel} · attempt ${detail.latestPayment.attemptNo}`
                    : latestPaymentLabel
                }
              />
            ) : null}
          </dl>
          {paymentError ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn&apos;t start payment</AlertTitle>
              <AlertDescription>{paymentError}</AlertDescription>
            </Alert>
          ) : null}
          {canPay ? (
            <Button
              type="button"
              disabled={paymentSubmitting}
              onClick={() => void startPayment()}
            >
              {paymentSubmitting
                ? "Starting payment…"
                : detail.latestPayment &&
                    ["FAILED", "CANCELLED", "PENDING", "INITIATED"].includes(
                      detail.latestPayment.status,
                    )
                  ? "Retry payment"
                  : "Pay now"}
            </Button>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <PartyCard title="Sender" party={detail.sender} />
        <PartyCard title="Receiver" party={detail.receiver} />
      </div>

      {/* Route + parcel facts */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-1.5 text-sm">
              <Truck aria-hidden className="size-4 text-muted-foreground" />
              Route
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            <BranchBlock label="Origin" branch={detail.originBranch} />
            <BranchBlock label="Destination" branch={detail.destinationBranch} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-1.5 text-sm">
              <Calendar aria-hidden className="size-4 text-muted-foreground" />
              Parcel
            </CardTitle>
            <CardDescription>
              {detail.category || "No category"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm">{detail.description}</p>
            <dl className="grid grid-cols-2 gap-4">
              <DetailRow label="Weight" value={weightLabel} />
              <DetailRow
                label="Declared value"
                value={
                  detail.declaredValuePoisha === null
                    ? "—"
                    : formatPoisha(detail.declaredValuePoisha)
                }
              />
              <DetailRow
                label="Delivery charge"
                value={formatPoisha(detail.deliveryFeePoisha)}
              />
              <DetailRow
                label="Total due"
                value={formatPoisha(detail.totalDuePoisha)}
              />
            </dl>
          </CardContent>
        </Card>
      </div>

      {/* Delivery instructions */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Delivery instructions</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            {detail.deliveryInstructions || "None provided."}
          </p>
        </CardContent>
      </Card>

      {/* Tracking timeline */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Tracking timeline</CardTitle>
          <CardDescription>
            Every recorded event, oldest first, shown in Bangladesh time.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {timelineFailure ? (
            <div className="space-y-3">
              <Alert variant="destructive">
                <AlertTitle>Couldn&apos;t load the timeline</AlertTitle>
                <AlertDescription>{timelineFailure.message}</AlertDescription>
              </Alert>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 text-sm font-medium underline underline-offset-4"
                onClick={reload}
              >
                <RefreshCw aria-hidden className="size-3.5" />
                Try again
              </button>
            </div>
          ) : timeline ? (
            <Timeline items={timeline.items} />
          ) : (
            <div className="space-y-3">
              <Skeleton className="h-16 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
