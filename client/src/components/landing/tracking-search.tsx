"use client";

import { ArrowRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface TrackingSearchProps {
  /** Prefills the input (used by the /track page). */
  defaultValue?: string;
  /** Element id for the accessible label to point at. */
  id?: string;
  autoFocus?: boolean;
}

/**
 * Quick Tracking ID search box (requirement PUB-01).
 *
 * Submits as a plain GET form to /track, so it works without JavaScript
 * and the Tracking ID lands in the URL for the public tracking result.
 */
export function TrackingSearch({
  defaultValue,
  id = "tracking-id",
  autoFocus,
}: TrackingSearchProps) {
  return (
    <form action="/track" method="get" className="w-full">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <label htmlFor={id} className="sr-only">
            Tracking ID
          </label>
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            id={id}
            name="trackingId"
            defaultValue={defaultValue}
            placeholder="Enter your Tracking ID"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={64}
            autoFocus={autoFocus}
            className="h-12 rounded-xl bg-background pl-9 pr-3 shadow-sm md:text-sm"
          />
        </div>
        <Button
          type="submit"
          size="lg"
          className="h-12 gap-2 rounded-xl px-6"
        >
          Track parcel
          <ArrowRight aria-hidden />
        </Button>
      </div>
    </form>
  );
}
