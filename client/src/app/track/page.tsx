import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { Clock, SearchX, WifiOff } from "lucide-react";
import { TrackingSearch } from "@/components/landing/tracking-search";
import { ParcelStatusBadge } from "@/components/parcel/status-badges";
import { TrackingTimeline } from "@/components/parcel/tracking-timeline";
import { TrackRetryButton } from "@/components/track/track-retry-button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { serverApiRequest } from "@/lib/api-server";
import { formatDhakaDate } from "@/lib/parcel-display";
import {
  areaDistrictLabel,
  branchLocationLabel,
  classifyTrackLookup,
  toPublicTimelineItems,
  type PublicTrackingResult,
  type TrackLookupState,
} from "@/lib/track-display";

export const metadata: Metadata = {
  title: "Track a parcel",
  description:
    "Enter a ParcelPro Tracking ID to see the current status and delivery timeline.",
};

/**
 * Initial state — no Tracking ID submitted yet. The hint doubles as the
 * format guidance visitors need before their first search.
 */
function InitialHint() {
  return (
    <p className="rounded-xl border bg-muted/40 p-6 text-center text-sm text-muted-foreground">
      Your Tracking ID looks like the reference printed on your booking
      confirmation.
    </p>
  );
}

interface FailureCopy {
  title: string;
  body: string;
  icon: typeof SearchX;
  retry: boolean;
}

const FAILURE_COPY: Record<TrackLookupState, FailureCopy> = {
  invalid: {
    icon: SearchX,
    title: "That doesn't look like a Tracking ID",
    body: "Tracking IDs are printed on your booking confirmation and look like PP-XXXXXX. Check the ID and search again.",
    retry: false,
  },
  "not-found": {
    icon: SearchX,
    title: "No parcel found",
    body: "Nothing matches that Tracking ID. Double-check the reference on your booking confirmation, or search for another parcel above.",
    retry: false,
  },
  "rate-limited": {
    icon: Clock,
    title: "Too many lookups",
    body: "Please wait a moment before searching again.",
    retry: true,
  },
  error: {
    icon: WifiOff,
    title: "Couldn't load tracking",
    body: "Something went wrong reaching the server. Try again in a moment.",
    retry: true,
  },
};

/** Invalid / not-found / rate-limited / network failure result states. */
function TrackFailure({
  state,
  trackingId,
}: {
  state: TrackLookupState;
  trackingId: string;
}) {
  const copy = FAILURE_COPY[state];
  const Icon = copy.icon;
  return (
    <div
      role="status"
      className="rounded-xl border bg-card p-6 text-center shadow-xs"
    >
      <Icon aria-hidden className="mx-auto size-6 text-muted-foreground" />
      <p className="mt-3 text-sm font-medium">{copy.title}</p>
      <p className="mt-1 text-sm text-muted-foreground">
        {state === "invalid" || state === "not-found" ? (
          <span className="mb-1 block font-mono break-all">{trackingId}</span>
        ) : null}
        {copy.body}
      </p>
      {copy.retry ? (
        <div className="mt-4 flex justify-center">
          <TrackRetryButton />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Successful lookup: only the allow-listed public projection (docs/
 * api-design.md §5.20) — never parties, phones, addresses, payment or
 * actor data. Timestamps arrive UTC and render in Asia/Dhaka.
 */
function TrackingResult({ result }: { result: PublicTrackingResult }) {
  const currentBranch = branchLocationLabel(result.currentBranch);
  return (
    <div className="rounded-xl border bg-card p-6 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Clock
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground"
          />
          <p className="text-sm font-medium">
            Status for{" "}
            <span className="font-mono break-all">{result.trackingId}</span>
          </p>
        </div>
        <ParcelStatusBadge status={result.status} />
      </div>

      <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Booked
          </dt>
          <dd className="mt-0.5 text-sm">
            {formatDhakaDate(result.bookedAt) ?? "—"}
          </dd>
        </div>
        {result.estimatedDeliveryDate ? (
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Estimated delivery
            </dt>
            <dd className="mt-0.5 text-sm">
              {formatDhakaDate(result.estimatedDeliveryDate) ?? "—"}
            </dd>
          </div>
        ) : null}
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            From
          </dt>
          <dd className="mt-0.5 text-sm">{areaDistrictLabel(result.origin)}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            To
          </dt>
          <dd className="mt-0.5 text-sm">
            {areaDistrictLabel(result.destination)}
          </dd>
        </div>
        {currentBranch ? (
          <div className="sm:col-span-2">
            <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Currently at
            </dt>
            <dd className="mt-0.5 text-sm">{currentBranch}</dd>
          </div>
        ) : null}
      </dl>

      <div className="mt-6 border-t pt-4">
        <h2 className="text-sm font-semibold tracking-tight">
          Movement history
        </h2>
        <div className="mt-3">
          <TrackingTimeline items={toPublicTimelineItems(result.history)} />
        </div>
      </div>
    </div>
  );
}

/**
 * Fetches the public projection with the failure classified — the try/
 * catch only wraps the request (react-hooks/error-boundaries: JSX must
 * not be constructed inside try/catch).
 */
async function lookupTrack(
  submittedId: string,
): Promise<
  { ok: true; data: PublicTrackingResult } | { ok: false; state: TrackLookupState }
> {
  try {
    const { data } = await serverApiRequest<PublicTrackingResult>(
      `/api/v1/public/track/${encodeURIComponent(submittedId)}`,
    );
    return { ok: true, data };
  } catch (error) {
    return { ok: false, state: classifyTrackLookup(error) };
  }
}

async function TrackContent({
  searchParams,
}: {
  searchParams: PageProps<"/track">["searchParams"];
}) {
  const params = await searchParams;
  const rawId = Array.isArray(params.trackingId)
    ? params.trackingId[0]
    : params.trackingId;
  const submittedId = rawId?.trim();

  let result: ReactNode;
  if (!submittedId) {
    result = <InitialHint />;
  } else {
    // Public endpoint: no session needed, and `cache: "no-store"` inside
    // serverApiRequest keeps every lookup live (anonymous visitors only).
    const outcome = await lookupTrack(submittedId);
    result = outcome.ok ? (
      <TrackingResult result={outcome.data} />
    ) : (
      <TrackFailure state={outcome.state} trackingId={submittedId} />
    );
  }

  return (
    <>
      <div className="mt-8">
        <TrackingSearch
          id="track-page-id"
          defaultValue={submittedId}
          autoFocus={!submittedId}
        />
      </div>

      <div className="mt-8">{result}</div>
    </>
  );
}

export default function TrackPage(props: PageProps<"/track">) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-14 sm:px-6">
      <div className="text-center">
        <Badge variant="outline" className="gap-1.5">
          <SearchX aria-hidden className="size-3.5" />
          Public tracking
        </Badge>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight">
          Track a parcel
        </h1>
        <p className="mt-2 text-sm text-muted-foreground sm:text-base">
          Enter the Tracking ID from your booking confirmation. No account is
          required.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="mt-8 space-y-4">
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
        }
      >
        <TrackContent searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}
