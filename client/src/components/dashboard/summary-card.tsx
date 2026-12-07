import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "cn";

interface SummaryCardProps {
  label: string;
  icon: LucideIcon;
  /** null = the backend endpoint does not exist yet → documented placeholder, not fake data. */
  value: string | number | null;
  hint?: string;
}

export function SummaryCard({ label, icon: Icon, value, hint }: SummaryCardProps) {
  const unavailable = value === null;

  return (
    <Card size="sm" className="ring-1 ring-foreground/10">
      <CardContent className="px-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <Icon className="size-4 text-muted-foreground" aria-hidden />
        </div>
        <p
          className={cn(
            "mt-2 text-2xl font-semibold tracking-tight",
            unavailable && "text-muted-foreground/50",
          )}
        >
          {unavailable ? "—" : value}
        </p>
        {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
      </CardContent>
    </Card>
  );
}
