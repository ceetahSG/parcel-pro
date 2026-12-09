"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { pageSummary, type AdminListMeta } from "@/lib/admin-display";

interface AdminPaginationProps {
  meta: AdminListMeta | null;
  /** Noun for the summary line ("branch", "parcel", "row") — pluralised by the helper. */
  noun: string;
  /** Optional suffix after the summary (active filter echo). */
  suffix?: string;
  onPrevious: () => void;
  onNext: () => void;
  /** True while a new page is loading — buttons disable but stay visible. */
  busy?: boolean;
}

/**
 * Prev/Next pagination shared by every admin list. The parent owns page
 * state (the URL is the source of truth); this component only renders the
 * summary and calls back. Hidden entirely for an empty list.
 */
export function AdminPagination({
  meta,
  noun,
  suffix,
  onPrevious,
  onNext,
  busy = false,
}: AdminPaginationProps) {
  if (!meta || meta.total === 0) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">
        {pageSummary(meta, noun)}
        {suffix ? <span>{suffix}</span> : null}
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || meta.page <= 1}
          onClick={onPrevious}
        >
          <ChevronLeft aria-hidden className="size-3.5" />
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || meta.page >= meta.totalPages}
          onClick={onNext}
        >
          Next
          <ChevronRight aria-hidden className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
