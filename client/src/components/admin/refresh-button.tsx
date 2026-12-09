"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

/**
 * Server-rendered retry: re-runs the page's server fetches (server
 * components can't hold a retry callback of their own).
 */
export function RefreshButton({ label = "Try again" }: { label?: string }) {
  const router = useRouter();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => router.refresh()}
    >
      <RefreshCw aria-hidden className="size-3.5" />
      {label}
    </Button>
  );
}
