"use client";

import { useRouter } from "next/navigation";
import { CalendarRange } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { validateAdminDateRange } from "@/lib/admin-display";

interface PeriodFilterProps {
  from: string | null;
  to: string | null;
}

/**
 * Asia/Dhaka date-range picker for the dashboard and list URLs. The range
 * is validated with the same rule the API applies (from <= to) before it is
 * pushed into the URL — the server re-validates regardless.
 */
export function PeriodFilter({ from, to }: PeriodFilterProps) {
  const router = useRouter();

  const apply = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const nextFrom = data.get("from")?.toString().trim() || undefined;
    const nextTo = data.get("to")?.toString().trim() || undefined;
    if (validateAdminDateRange(nextFrom, nextTo)) return;
    const params = new URLSearchParams();
    if (nextFrom) params.set("from", nextFrom);
    if (nextTo) params.set("to", nextTo);
    const queryString = params.toString();
    router.push(queryString ? `?${queryString}` : window.location.pathname);
  };

  const clear = () => router.push(window.location.pathname);

  return (
    <form
      onSubmit={apply}
      className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3 shadow-xs"
    >
      <div className="space-y-1.5">
        <Label htmlFor="period-from" className="text-xs text-muted-foreground">
          From (Asia/Dhaka)
        </Label>
        <Input id="period-from" name="from" type="date" defaultValue={from ?? ""} className="h-9" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="period-to" className="text-xs text-muted-foreground">
          To (Asia/Dhaka)
        </Label>
        <Input id="period-to" name="to" type="date" defaultValue={to ?? ""} className="h-9" />
      </div>
      <Button type="submit" variant="outline" size="sm">
        <CalendarRange aria-hidden className="size-3.5" />
        Apply range
      </Button>
      {from || to ? (
        <Button type="button" variant="ghost" size="sm" onClick={clear}>
          All time
        </Button>
      ) : null}
    </form>
  );
}
