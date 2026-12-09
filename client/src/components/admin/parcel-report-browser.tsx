"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Package, Search, X } from "lucide-react";
import { AdminPagination } from "@/components/admin/admin-pagination";
import { CsvExportButton } from "@/components/admin/csv-export-button";
import { FilterSelect } from "@/components/admin/filter-select";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  formatMoney,
  validateAdminDateRange,
  type AdminBranchListItem,
} from "@/lib/admin-display";
import {
  formatDhakaDate,
  PARCEL_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  parcelStatusLabel,
  parcelStatusTone,
  paymentMethodLabel,
  paymentStatusLabel,
  paymentStatusTone,
} from "@/lib/parcel-display";
import {
  buildParcelReportApiQuery,
  type ParcelReportMeta,
  type ParcelReportRow,
  type ParcelReportSearchState,
} from "@/lib/reports-display";

interface ParcelReportBrowserProps {
  items: ParcelReportRow[];
  meta: ParcelReportMeta;
  state: ParcelReportSearchState;
  branches: AdminBranchListItem[];
}

export function ParcelReportBrowser({
  items,
  meta,
  state,
  branches,
}: ParcelReportBrowserProps) {
  const router = useRouter();
  const [from, setFrom] = useState(state.from ?? "");
  const [to, setTo] = useState(state.to ?? "");
  const [status, setStatus] = useState(state.status ?? "");
  const [paymentMethod, setPaymentMethod] = useState(state.paymentMethod ?? "");
  const [paymentStatus, setPaymentStatus] = useState(state.paymentStatus ?? "");
  const [originBranchId, setOriginBranchId] = useState(state.originBranchId ?? "");
  const [destinationBranchId, setDestinationBranchId] = useState(state.destinationBranchId ?? "");
  const [search, setSearch] = useState(state.search ?? "");
  const [sort, setSort] = useState(state.sort);
  const [dateError, setDateError] = useState<string | null>(null);

  const pushState = (next: ParcelReportSearchState) => {
    const query = buildParcelReportApiQuery(next, { includePagination: false });
    const params = new URLSearchParams(query);
    if (next.page > 1) params.set("page", String(next.page));
    const qs = params.toString();
    router.push(qs ? `/admin/reports/parcels?${qs}` : "/admin/reports/parcels");
  };

  const handleFilterSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const err = validateAdminDateRange(from || undefined, to || undefined);
    if (err) {
      setDateError(err);
      return;
    }
    setDateError(null);
    pushState({
      from: from || undefined,
      to: to || undefined,
      status: status || undefined,
      paymentMethod: paymentMethod || undefined,
      paymentStatus: paymentStatus || undefined,
      originBranchId: originBranchId || undefined,
      destinationBranchId: destinationBranchId || undefined,
      search: search.trim() || undefined,
      sort,
      page: 1,
    });
  };

  const handleReset = () => {
    setFrom("");
    setTo("");
    setStatus("");
    setPaymentMethod("");
    setPaymentStatus("");
    setOriginBranchId("");
    setDestinationBranchId("");
    setSearch("");
    setSort("createdAt:desc");
    setDateError(null);
    router.push("/admin/reports/parcels");
  };

  const exportQuery = buildParcelReportApiQuery(state, { includePagination: false });

  const branchOptions = branches.map((b) => ({
    value: b.id,
    label: `${b.branchCode} — ${b.name}`,
  }));

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Filter Parcel Report</CardTitle>
              <CardDescription>
                {meta.total} matching parcel{meta.total === 1 ? "" : "s"} · Total delivery charges:{" "}
                <span className="font-medium text-foreground">
                  {formatMoney(meta.summary.totalDeliveryChargesPoisha)}
                </span>
              </CardDescription>
            </div>
            <CsvExportButton
              endpointPath="/api/v1/admin/reports/parcels/export"
              queryString={exportQuery}
              filename="parcelpro-parcel-report.csv"
            />
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleFilterSubmit} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="parcel-rep-search" className="text-xs text-muted-foreground">
                  Tracking ID
                </Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                  <Input
                    id="parcel-rep-search"
                    placeholder="e.g. PP-"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="h-9 pl-8"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="parcel-rep-from" className="text-xs text-muted-foreground">
                  From (Asia/Dhaka)
                </Label>
                <Input
                  id="parcel-rep-from"
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className="h-9"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="parcel-rep-to" className="text-xs text-muted-foreground">
                  To (Asia/Dhaka)
                </Label>
                <Input
                  id="parcel-rep-to"
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className="h-9"
                />
              </div>

              <FilterSelect
                id="parcel-rep-status"
                label="Parcel status"
                value={status}
                onChange={(v) => setStatus(v ?? "")}
                options={Object.keys(PARCEL_STATUS_LABELS).map((s) => ({
                  value: s,
                  label: parcelStatusLabel(s),
                }))}
              />

              <FilterSelect
                id="parcel-rep-method"
                label="Payment method"
                value={paymentMethod}
                onChange={(v) => setPaymentMethod(v ?? "")}
                options={[
                  { value: "PREPAID", label: "Prepaid" },
                  { value: "COD", label: "Cash on Delivery (COD)" },
                ]}
              />

              <FilterSelect
                id="parcel-rep-paystatus"
                label="Payment status"
                value={paymentStatus}
                onChange={(v) => setPaymentStatus(v ?? "")}
                options={Object.keys(PAYMENT_STATUS_LABELS).map((s) => ({
                  value: s,
                  label: paymentStatusLabel(s),
                }))}
              />

              <FilterSelect
                id="parcel-rep-origin"
                label="Origin branch"
                value={originBranchId}
                onChange={(v) => setOriginBranchId(v ?? "")}
                options={branchOptions}
              />

              <FilterSelect
                id="parcel-rep-dest"
                label="Destination branch"
                value={destinationBranchId}
                onChange={(v) => setDestinationBranchId(v ?? "")}
                options={branchOptions}
              />
            </div>

            {dateError ? <p className="text-xs text-destructive">{dateError}</p> : null}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <Label htmlFor="parcel-rep-sort" className="text-xs text-muted-foreground">
                  Sort:
                </Label>
                <select
                  id="parcel-rep-sort"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                  className="h-8 rounded-md border bg-background px-2 text-xs"
                >
                  <option value="createdAt:desc">Newest first</option>
                  <option value="createdAt:asc">Oldest first</option>
                  <option value="trackingId:asc">Tracking ID (A–Z)</option>
                  <option value="trackingId:desc">Tracking ID (Z–A)</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={handleReset}>
                  <X className="size-3.5" />
                  Clear
                </Button>
                <Button type="submit" size="sm">
                  Apply filters
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      {items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Package className="size-8 text-muted-foreground" />
            <p className="mt-3 text-sm font-medium">No parcels match the active filters</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Adjust your date range, branch or status filters to view records.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Tracking ID</th>
                    <th className="px-4 py-3">Booked</th>
                    <th className="px-4 py-3">Origin → Destination</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Payment</th>
                    <th className="px-4 py-3 text-right">Delivery Charge</th>
                    <th className="px-4 py-3 text-right">COD Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {items.map((row) => (
                    <tr key={row.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3 font-mono text-xs font-medium">
                        <Link
                          href={`/admin/parcels?search=${encodeURIComponent(row.trackingId)}`}
                          className={buttonVariants({ variant: "link", size: "xs" }) + " px-0 font-mono"}
                        >
                          {row.trackingId}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                        {formatDhakaDate(row.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className="font-medium">{row.origin?.branchCode ?? "—"}</span>
                        <span className="mx-1 text-muted-foreground">→</span>
                        <span className="font-medium">{row.destination?.branchCode ?? "—"}</span>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={parcelStatusTone(row.status)}>
                          {parcelStatusLabel(row.status)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="text-[11px]">
                            {paymentMethodLabel(row.paymentMethod)}
                          </Badge>
                          <Badge variant={paymentStatusTone(row.paymentStatus)}>
                            {paymentStatusLabel(row.paymentStatus)}
                          </Badge>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">
                        {formatMoney(row.deliveryFeePoisha)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                        {row.paymentMethod === "COD" ? formatMoney(row.totalDuePoisha) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <AdminPagination
        meta={meta}
        noun="parcel"
        onPrevious={() => pushState({ ...state, page: Math.max(1, state.page - 1) })}
        onNext={() => pushState({ ...state, page: Math.min(meta.totalPages, state.page + 1) })}
      />
    </div>
  );
}
