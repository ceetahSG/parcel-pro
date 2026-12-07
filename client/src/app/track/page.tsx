import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Clock, SearchX } from "lucide-react";
import { TrackingSearch } from "@/components/landing/tracking-search";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Track a parcel",
  description:
    "Enter a ParcelPro Tracking ID to see the current status and delivery timeline.",
};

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

  return (
    <>
      <div className="mt-8">
        <TrackingSearch
          id="track-page-id"
          defaultValue={submittedId}
          autoFocus={!submittedId}
        />
      </div>

      <div className="mt-8">
        {!submittedId ? (
          <p className="rounded-xl border bg-muted/40 p-6 text-center text-sm text-muted-foreground">
            Your Tracking ID looks like the reference printed on your booking
            confirmation.
          </p>
        ) : (
          <div className="rounded-xl border bg-card p-6 shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Clock aria-hidden className="size-4 text-muted-foreground" />
              <p className="text-sm font-medium">
                Status lookup for{" "}
                <span className="font-mono">{submittedId}</span>
              </p>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              Live tracking results are launching soon. In the meantime you can
              <Link
                href="/login"
                className="underline underline-offset-4 hover:text-foreground"
              >
                {" "}
                sign in
              </Link>{" "}
              to see the parcels on your account, or contact your drop-off
              branch.
            </p>
          </div>
        )}
      </div>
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
