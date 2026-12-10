"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

/**
 * Re-runs the current /track lookup (router.refresh re-executes the
 * server component and its API call) without changing the URL, so a
 * network or server error can be retried in place.
 */
export function TrackRetryButton({ label = "Try again" }: { label?: string }) {
  const router = useRouter();
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => router.refresh()}>
      <RefreshCw aria-hidden className="size-3.5" />
      {label}
    </Button>
  );
}
