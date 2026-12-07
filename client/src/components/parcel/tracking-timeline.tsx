import { History, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  failureReasonLabel,
  formatDhakaDateTime,
  type TrackingEventItem,
} from "@/lib/parcel-display";
import { ParcelStatusBadge } from "@/components/parcel/status-badges";
import { cn } from "cn";

/**
 * Chronological tracking timeline — oldest first, latest event highlighted.
 * Every timestamp is a UTC instant from the API rendered in Asia/Dhaka.
 * Events are shown exactly as returned; nothing is invented client-side.
 */
export function TrackingTimeline({ items }: { items: TrackingEventItem[] }) {
  if (items.length === 0) {
    return (
      <div className="rounded-xl border bg-muted/40 p-6 text-center">
        <History
          aria-hidden
          className="mx-auto size-5 text-muted-foreground"
        />
        <p className="mt-2 text-sm font-medium">No tracking events yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          This parcel has no history recorded. Events appear here as soon as
          the branch scans it.
        </p>
      </div>
    );
  }

  return (
    <ol className="space-y-0">
      {items.map((event, index) => {
        const isLatest = index === items.length - 1;
        const timestamp = formatDhakaDateTime(event.occurredAt);

        return (
          <li key={event.sequence} className="relative flex gap-3 pb-5 last:pb-0">
            {/* Connecting rail between events (hidden after the last one). */}
            {index < items.length - 1 && (
              <span
                aria-hidden
                className="absolute top-5 left-[7px] h-full w-px bg-border"
              />
            )}
            <span
              aria-hidden
              className={cn(
                "relative mt-1.5 size-3.5 shrink-0 rounded-full border-2",
                isLatest
                  ? "border-primary bg-primary"
                  : "border-muted-foreground/40 bg-background",
              )}
            />
            <div
              className={cn(
                "min-w-0 flex-1 rounded-xl border p-3 sm:p-4",
                isLatest && "border-primary/40 bg-primary/5 shadow-xs",
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <ParcelStatusBadge status={event.status} />
                {isLatest && (
                  <Badge variant="outline" className="gap-1.5">
                    <span
                      aria-hidden
                      className="size-1.5 rounded-full bg-primary"
                    />
                    Latest
                  </Badge>
                )}
                <time
                  dateTime={event.occurredAt}
                  className="ml-auto text-xs whitespace-nowrap text-muted-foreground tabular-nums"
                >
                  {timestamp ?? "—"}
                </time>
              </div>

              {event.branch && (
                <p className="mt-2 flex items-start gap-1.5 text-sm">
                  <MapPin
                    aria-hidden
                    className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                  />
                  <span>
                    {event.branch.name}
                    {event.branch.area || event.branch.district
                      ? ` · ${[event.branch.area, event.branch.district]
                          .filter(Boolean)
                          .join(", ")}`
                      : ""}
                  </span>
                </p>
              )}

              {event.failureReason && (
                <p className="mt-1 text-sm font-medium text-destructive">
                  {failureReasonLabel(event.failureReason)}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
