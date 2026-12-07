"use client";

import { useEffect, useState } from "react";
import { Building2, MapPin, Phone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api-client";

/** Shape returned by GET /api/v1/public/branches. */
interface PublicBranch {
  id?: string;
  _id?: string;
  branchCode: string;
  name?: string;
  /** Legacy key still present in dev data until the branch migration runs. */
  Name?: string;
  area?: string;
  district?: string;
  addressLine?: string;
  /** Legacy key still present in dev data until the branch migration runs. */
  address?: string;
  phone?: string;
}

/** Static fallback shown when the API is unreachable (requirement PUB-01). */
const COVERAGE_CITIES = [
  "Dhaka",
  "Chattogram",
  "Sylhet",
  "Khulna",
  "Rajshahi",
  "Rangpur",
  "Barishal",
  "Mymensingh",
];

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; branches: PublicBranch[] };

const displayName = (branch: PublicBranch): string =>
  branch.name?.trim() || branch.Name?.trim() || branch.branchCode;

const displayAddress = (branch: PublicBranch): string | null => {
  const line = branch.addressLine?.trim() || branch.address?.trim();
  const place = [branch.area, branch.district].filter(Boolean).join(", ");
  if (line && place) return `${line} — ${place}`;
  return line || place || null;
};

const sortBranches = (branches: PublicBranch[]): PublicBranch[] =>
  [...branches].sort((a, b) =>
    displayName(a).localeCompare(displayName(b), "en", { sensitivity: "base" }),
  );

function CoverageFallback({ title, note }: { title: string; note: string }) {
  return (
    <div className="rounded-xl border bg-muted/40 p-6">
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{note}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {COVERAGE_CITIES.map((city) => (
          <Badge key={city} variant="outline">
            {city}
          </Badge>
        ))}
      </div>
    </div>
  );
}

/**
 * Live list of active drop-off branches (requirement PUB-01:
 * "only active branches appear"). Falls back to a static coverage
 * list when the API cannot be reached.
 */
export function BranchGrid() {
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;

    apiFetch<PublicBranch[]>("/api/v1/public/branches")
      .then((branches) => {
        if (!cancelled) {
          setState({ status: "ready", branches: sortBranches(branches) });
        }
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "loading") {
    return (
      <div aria-hidden className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <Skeleton key={index} className="h-32 rounded-xl" />
        ))}
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <CoverageFallback
        title="Branch list is temporarily unavailable."
        note="We serve drop-off branches in every division of Bangladesh — please try again shortly."
      />
    );
  }

  if (state.branches.length === 0) {
    return (
      <CoverageFallback
        title="No active branches listed yet."
        note="Coverage across Bangladesh:"
      />
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {state.branches.map((branch) => {
        const address = displayAddress(branch);
        return (
          <div
            key={branch.id ?? branch._id ?? branch.branchCode}
            className="flex flex-col gap-2 rounded-xl border bg-card p-5 shadow-xs transition-colors hover:border-foreground/20"
          >
            <div className="flex items-start justify-between gap-3">
              <span className="flex items-center gap-2 font-medium">
                <Building2
                  aria-hidden
                  className="size-4 text-muted-foreground"
                />
                {displayName(branch)}
              </span>
              <Badge variant="secondary" className="font-mono text-[0.7rem]">
                {branch.branchCode}
              </Badge>
            </div>

            {address && (
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <MapPin aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                <span>{address}</span>
              </p>
            )}

            {branch.phone && (
              <a
                href={`tel:${branch.phone.replace(/\s+/g, "")}`}
                className="flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <Phone aria-hidden className="size-3.5 shrink-0" />
                {branch.phone}
              </a>
            )}
          </div>
        );
      })}
    </div>
  );
}
