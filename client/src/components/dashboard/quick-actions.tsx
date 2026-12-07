import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowUpRight, Clock } from "lucide-react";
import { cn } from "cn";

export interface QuickAction {
  href?: string;
  label: string;
  description: string;
  icon: LucideIcon;
}

interface QuickActionsProps {
  actions: QuickAction[];
  title?: string;
}

/**
 * Dashboard quick actions. Actions with an `href` navigate; actions without
 * one render as an explicitly disabled "planned" placeholder (no fake links,
 * no invented endpoints).
 */
export function QuickActions({ actions, title = "Quick actions" }: QuickActionsProps) {
  return (
    <section aria-label={title}>
      <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </h2>
      <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {actions.map((action) => {
          const icon = <action.icon className="size-5 shrink-0" aria-hidden />;
          const body = (
            <>
              <div className="flex items-center gap-2">
                {icon}
                <span className="font-medium">{action.label}</span>
                {action.href ? (
                  <ArrowUpRight
                    className="ml-auto size-4 text-muted-foreground"
                    aria-hidden
                  />
                ) : null}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{action.description}</p>
              {!action.href ? (
                <span className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <Clock className="size-3" aria-hidden />
                  Planned — not built yet
                </span>
              ) : null}
            </>
          );

          const base =
            "block rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10 transition-colors";

          return action.href ? (
            <Link key={action.label} href={action.href} className={cn(base, "hover:bg-muted/50 hover:ring-primary/40")}>
              {body}
            </Link>
          ) : (
            <div
              key={action.label}
              aria-disabled="true"
              className={cn(base, "cursor-not-allowed opacity-75")}
            >
              {body}
            </div>
          );
        })}
      </div>
    </section>
  );
}
