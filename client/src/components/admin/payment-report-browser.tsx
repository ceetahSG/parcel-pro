"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Banknote, CheckCircle2, CreditCard, Search, Wallet, X, XCircle } from "lucide-react";
import { AdminPagination } from "@/components/admin/admin-pagination";
import { CsvExportButton } from "@/components/admin/csv-export-button";
import { FilterSelect } from "@/components/admin/filter-select";
import { SummaryCard } from "@/components/dashboard/summary-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  paymentStatusLabel,
  paymentStatusTone,
} from "@/lib/parcel-display";
import {
  buildPaymentReportApiQuery,
  type PaymentReportMeta,
  type PaymentReportRow,
  type PaymentReportSearchState,
} from "@/lib/reports-display";

interface PaymentReportBrowserProps {
  items: PaymentReportRow[];
  meta: PaymentReportMeta;
  state: PaymentReportSearchState;
  branches: AdminBranchListItem[];
}

export function PaymentReportBrowser({
  items,
  meta,
  state,
  branches,
}: PaymentReportBrowserProps) {
  const router = useRouter();
  const [from, setFrom] = useState(state.from ?? "");
  const [to, setTo] = useState(state.to ?? "");
  const [kind, setKind] = useState(state.kind ?? "");
  const [method, setMethod] = useState(state.method ?? "");
  const [status, setStatus] = useState(state.status ?? "");
  const [branchId, setBranchId] = useState(state.branchId ?? "");
  const [search, setSearch] = useState(state.search ?? "");
  const [dateError, setDateError] = useState<string | null>(null);

  const pushState = (next: PaymentReportSearchState) => {
    const query = buildPaymentReportApiQuery(next, { includePagination: false });
    const params = new URLSearchParams(query);
    if (next.page > 1) params.set("page", String(next.page));
    const qs = params.toString();
    router.push(qs ? `/admin/reports/payments?${qs}` : "/admin/reports/payments");
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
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
      kind: kind || undefined,
      method: method || undefined,
      status: status || undefined,
      branchId: branchId || undefined,
      search: search.trim() || undefined,
      page: 1,
    });
  };

  const handleReset = () => {
    setFrom("");
    setTo("");
    setKind("");
    setMethod("");
    setStatus("");
    setBranchId("");
    setSearch("");
    setDateError(null);
    router.push("/admin/reports/payments");
  };

  const { summary } = meta;
  const exportQuery = buildPaymentReportApiQuery(state, { includePagination: false });

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <SummaryCard
          label="Total Collected"
          icon={Wallet}
          value={formatMoney(summary.totalCollectedPoisha)}
          hint="Settled Prepaid + COD (no double counting)"
        />
        <SummaryCard
          label="Prepaid Settled"
          icon={CheckCircle2}
          value={formatMoney(summary.prepaid.paidAmountPoisha)}
          hint={`${summary.prepaid.paidCount} successful payment${summary.prepaid.paidCount === 1 ? "" : "s"}`}
        />
        <SummaryCard
          label="COD Collected"
          icon={Banknote}
          value={formatMoney(summary.cod.paidAmountPoisha)}
          hint={`${summary.cod.paidCount} delivery collection${summary.cod.paidCount === 1 ? "" : "s"}`}
        />
        <SummaryCard
          label="Pending Attempts"
          icon={CreditCard}
          value={formatMoney(summary.prepaid.pendingAmountPoisha)}
          hint={`${summary.prepaid.pendingCount} initiated/pending`}
        />
        <SummaryCard
          label="Failed Attempts"
          icon={XCircle}
          value={formatMoney(summary.prepaid.failedAmountPoisha)}
          hint={`${summary.prepaid.failedCount} failed (excluded from revenue)`}
        />
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Filter Payment & COD Report</CardTitle>
              <CardDescription>
                {meta.total} matching record{meta.total === 1 ? "" : "s"}
              </CardDescription>
            </div>
            <CsvExportButton
              endpointPath="/api/v1/admin/reports/payments/export"
              queryString={exportQuery}
              filename="parcelpro-payment-report.csv"
            />
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="pay-rep-search" className="text-xs text-muted-foreground">
                  Transaction / Bank / Refund ref
                </Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                  <Input
                    id="pay-rep-search"
                    placeholder="e.g. PP-TXN-"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="h-9 pl-8"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="pay-rep-from" className="text-xs text-muted-foreground">
                  From (Asia/Dhaka)
                </Label>
                <Input
                  id="pay-rep-from"
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className="h-9"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="pay-rep-to" className="text-xs text-muted-foreground">
                  To (Asia/Dhaka)
                </Label>
                <Input
                  id="pay-rep-to"
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className="h-9"
                />
              </div>

              <FilterSelect
                id="pay-rep-kind"
                label="Kind"
                value={kind}
                onChange={(v) => setKind(v ?? "")}
                options={[
                  { value: "PREPAID", label: "Prepaid" },
                  { value: "COD", label: "COD" },
                ]}
              />

              <FilterSelect
                id="pay-rep-method"
                label="Method"
                value={method}
                onChange={(v) => setMethod(v ?? "")}
                options={[
                  { value: "SSLCOMMERZ", label: "SSLCommerz" },
                  { value: "CASH", label: "Cash" },
                ]}
              />

              <FilterSelect
                id="pay-rep-status"
                label="Status"
                value={status}
                onChange={(v) => setStatus(v ?? "")}
                options={[
                  { value: "PAID", label: "Paid" },
                  { value: "PENDING", label: "Pending" },
                  { value: "INITIATED", label: "Initiated" },
                  { value: "FAILED", label: "Failed" },
                  { value: "CANCELLED", label: "Cancelled" },
                  { value: "REFUND_PENDING", label: "Refund pending" },
                  { value: "REFUNDED", label: "Refunded" },
                ]}
              />

              <FilterSelect
                id="pay-rep-branch"
                label="Collecting branch (COD)"
                value={branchId}
                onChange={(v) => setBranchId(v ?? "")}
                options={branches.map((b) => ({
                  value: b.id,
                  label: `${b.branchCode} — ${b.name}`,
                }))}
              />
            </div>

            {dateError ? <p className="text-xs text-destructive">{dateError}</p> : null}

            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" size="sm" onClick={handleReset}>
                <X className="size-3.5" />
                Clear
              </Button>
              <Button type="submit" size="sm">
                Apply filters
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <CreditCard className="size-8 text-muted-foreground" />
            <p className="mt-3 text-sm font-medium">No payment records match the active filters</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Try widening the date range or clearing the transaction filter.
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
                    <th className="px-4 py-3">Transaction Ref</th>
                    <th className="px-4 py-3">Parcel</th>
                    <th className="px-4 py-3">Kind / Method</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Branch</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Recorded</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {items.map((row) => (
                    <tr key={row.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3 font-mono text-xs">
                        <div>{row.transactionId ?? "—"}</div>
                        {row.bankTransactionId ? (
                          <div className="text-[11px] text-muted-foreground">
                            Bank: {row.bankTransactionId}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">
                        {row.trackingId ?? row.parcelId}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className="font-medium">{row.kind}</span> · {row.method}{" "}
                        <span className="text-muted-foreground">(#{row.attemptNo})</span>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={paymentStatusTone(row.status)}>
                          {paymentStatusLabel(row.status)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {row.branch ? `${row.branch.branchCode} — ${row.branch.name}` : "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">
                        {formatMoney(row.amountPoisha)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                        {formatDhakaDate(row.paidAt ?? row.collectedAt ?? row.createdAt)}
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
        noun="payment"
        onPrevious={() => pushState({ ...state, page: Math.max(1, state.page - 1) })}
        onNext={() => pushState({ ...state, page: Math.min(meta.totalPages, state.page + 1) })}
      />
    </div>
  );
}
