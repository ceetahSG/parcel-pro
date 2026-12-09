"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/admin-display";
import { parcelStatusLabel, parcelStatusTone } from "@/lib/parcel-display";
import {
  formatShortBdt,
  formatSuccessRate,
  type BookingsTrendPoint,
  type BranchPerformanceRow,
  type CollectionsTrendPoint,
} from "@/lib/reports-display";

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="flex h-48 items-center justify-center rounded-lg border border-dashed bg-muted/30 p-4 text-center text-sm text-muted-foreground">
      {message}
    </div>
  );
}

/**
 * Responsive SVG column chart for daily parcel bookings & deliveries.
 * Uses zero external charting libraries so the bundle stays lean.
 */
export function BookingsTrendChart({ points }: { points: BookingsTrendPoint[] }) {
  if (points.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Parcel bookings over time</CardTitle>
          <CardDescription>Daily booked vs delivered parcels (Asia/Dhaka)</CardDescription>
        </CardHeader>
        <CardContent>
          <EmptyChart message="No parcel bookings recorded in this period." />
        </CardContent>
      </Card>
    );
  }

  const visible = points.slice(-14);
  const maxBooked = Math.max(...visible.map((p) => p.booked), 1);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Parcel bookings over time</CardTitle>
            <CardDescription>
              Daily bookings vs delivered ({visible.length} day{visible.length === 1 ? "" : "s"}, Asia/Dhaka)
            </CardDescription>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-primary" />
              Booked
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-emerald-500" />
              Delivered
            </span>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="w-full overflow-x-auto">
          <div className="flex h-52 min-w-[320px] items-end gap-2 pt-6">
            {visible.map((point) => {
              const bookedHeight = Math.max(4, Math.round((point.booked / maxBooked) * 140));
              const deliveredHeight =
                point.delivered > 0
                  ? Math.max(4, Math.round((point.delivered / maxBooked) * 140))
                  : 0;

              return (
                <div
                  key={point.date}
                  className="flex flex-1 flex-col items-center gap-1.5"
                  title={`${point.date}: ${point.booked} booked, ${point.delivered} delivered, ${point.cancelled} cancelled (${formatMoney(point.deliveryChargesPoisha)})`}
                >
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {point.booked}
                  </span>
                  <div className="flex w-full max-w-9 items-end justify-center gap-1">
                    <div
                      className="w-1/2 rounded-t-sm bg-primary transition-all"
                      style={{ height: `${bookedHeight}px` }}
                    />
                    <div
                      className="w-1/2 rounded-t-sm bg-emerald-500 transition-all"
                      style={{ height: `${deliveredHeight}px` }}
                    />
                  </div>
                  <span className="text-[10px] tabular-nums text-muted-foreground">
                    {point.date.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Horizontal distribution bars for parcel statuses.
 */
export function StatusDistributionChart({
  statuses,
  total,
}: {
  statuses: Array<{ status: string; count: number }>;
  total: number;
}) {
  const nonZero = statuses.filter((row) => row.count > 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Parcel status distribution</CardTitle>
        <CardDescription>
          Share of {total} parcel{total === 1 ? "" : "s"} across lifecycle states
        </CardDescription>
      </CardHeader>
      <CardContent>
        {nonZero.length === 0 ? (
          <EmptyChart message="No parcels match the selected date range." />
        ) : (
          <div className="space-y-3">
            {statuses.map((row) => {
              const pct = total > 0 ? Math.round((row.count / total) * 1000) / 10 : 0;
              return (
                <div key={row.status} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <Badge variant={parcelStatusTone(row.status)}>
                      {parcelStatusLabel(row.status)}
                    </Badge>
                    <span className="tabular-nums text-muted-foreground">
                      <span className="font-medium text-foreground">{row.count}</span> ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Stacked bar chart for daily settled payment collections (Prepaid vs COD).
 */
export function CollectionsTrendChart({ points }: { points: CollectionsTrendPoint[] }) {
  if (points.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Payment collection over time</CardTitle>
          <CardDescription>Settled Prepaid & COD revenue (Asia/Dhaka)</CardDescription>
        </CardHeader>
        <CardContent>
          <EmptyChart message="No settled payments recorded in this period." />
        </CardContent>
      </Card>
    );
  }

  const visible = points.slice(-14);
  const maxTotal = Math.max(
    ...visible.map((p) => p.prepaidPoisha + p.codPoisha),
    1,
  );

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Payment collection over time</CardTitle>
            <CardDescription>
              Daily settled revenue ({visible.length} day{visible.length === 1 ? "" : "s"}, Asia/Dhaka)
            </CardDescription>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-sky-500" />
              Prepaid
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-amber-500" />
              COD
            </span>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="w-full overflow-x-auto">
          <div className="flex h-52 min-w-[320px] items-end gap-2 pt-6">
            {visible.map((point) => {
              const total = point.prepaidPoisha + point.codPoisha;
              const prepaidH =
                point.prepaidPoisha > 0
                  ? Math.max(3, Math.round((point.prepaidPoisha / maxTotal) * 140))
                  : 0;
              const codH =
                point.codPoisha > 0
                  ? Math.max(3, Math.round((point.codPoisha / maxTotal) * 140))
                  : 0;

              return (
                <div
                  key={point.date}
                  className="flex flex-1 flex-col items-center gap-1.5"
                  title={`${point.date}: Prepaid ${formatMoney(point.prepaidPoisha)} (${point.prepaidCount}×) · COD ${formatMoney(point.codPoisha)} (${point.codCount}×)`}
                >
                  <span className="text-[10px] font-medium tabular-nums text-muted-foreground">
                    {formatShortBdt(total)}
                  </span>
                  <div className="flex w-7 flex-col justify-end overflow-hidden rounded-t-sm">
                    {prepaidH > 0 ? (
                      <div className="w-full bg-sky-500" style={{ height: `${prepaidH}px` }} />
                    ) : null}
                    {codH > 0 ? (
                      <div className="w-full bg-amber-500" style={{ height: `${codH}px` }} />
                    ) : null}
                  </div>
                  <span className="text-[10px] tabular-nums text-muted-foreground">
                    {point.date.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Branch performance comparison bar chart based on tracking history events.
 */
export function BranchComparisonChart({ branches }: { branches: BranchPerformanceRow[] }) {
  const active = branches.filter(
    (b) => b.received > 0 || b.dispatched > 0 || b.delivered > 0 || b.failedDeliveries > 0,
  );

  if (active.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Branch performance comparison</CardTitle>
          <CardDescription>Received, dispatched and delivered volume by branch</CardDescription>
        </CardHeader>
        <CardContent>
          <EmptyChart message="No branch handling events recorded in this period." />
        </CardContent>
      </Card>
    );
  }

  const maxMetric = Math.max(
    ...active.map((b) => Math.max(b.received, b.dispatched, b.delivered)),
    1,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Branch performance comparison</CardTitle>
        <CardDescription>
          Event volume from tracking history ({active.length} active branch{active.length === 1 ? "" : "es"})
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {active.slice(0, 8).map((row) => (
          <div key={row.branch.id} className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium">
                {row.branch.name}{" "}
                <span className="font-mono text-muted-foreground">
                  ({row.branch.branchCode})
                </span>
              </span>
              <span className="tabular-nums text-muted-foreground">
                Rx {row.received} · Disp {row.dispatched} · Del {row.delivered} · Rate{" "}
                <span className="font-medium text-foreground">
                  {formatSuccessRate(row.deliverySuccessRate)}
                </span>
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <div className="h-2 overflow-hidden rounded-full bg-muted" title={`Received: ${row.received}`}>
                <div
                  className="h-full rounded-full bg-sky-500"
                  style={{ width: `${Math.round((row.received / maxMetric) * 100)}%` }}
                />
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted" title={`Dispatched: ${row.dispatched}`}>
                <div
                  className="h-full rounded-full bg-indigo-500"
                  style={{ width: `${Math.round((row.dispatched / maxMetric) * 100)}%` }}
                />
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted" title={`Delivered: ${row.delivered}`}>
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{ width: `${Math.round((row.delivered / maxMetric) * 100)}%` }}
                />
              </div>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
