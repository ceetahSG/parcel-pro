"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AdminBranchInput } from "@/lib/admin-display";

export interface BranchFormFailure {
  message: string;
  requestId?: string;
  /** Per-field messages from the API's VALIDATION_ERROR details. */
  details?: Array<{ field?: string; message: string }>;
}

interface BranchFormProps {
  mode: "create" | "edit";
  initial: Partial<AdminBranchInput>;
  submitting: boolean;
  failure: BranchFormFailure | null;
  /** Called with the changed fields only (create: all fields). */
  onSubmit: (values: Partial<AdminBranchInput>) => void;
  onCancel: () => void;
}

const FIELD_LABELS: Record<keyof AdminBranchInput, string> = {
  branchCode: "Branch code",
  name: "Branch name",
  addressLine: "Address",
  district: "District",
  area: "Area",
  phone: "Phone",
};

const FIELDS: Array<{ key: keyof AdminBranchInput; placeholder: string; hint?: string }> = [
  { key: "branchCode", placeholder: "DHK-01", hint: "Letters, numbers, hyphens — saved upper-case" },
  { key: "name", placeholder: "Dhanmondi Hub" },
  { key: "addressLine", placeholder: "House 12, Road 5, Dhanmondi" },
  { key: "district", placeholder: "Dhaka" },
  { key: "area", placeholder: "Dhanmondi" },
  { key: "phone", placeholder: "01712345678" },
];

/**
 * Create/edit branch fields. All inputs are required by the API on create;
 * on edit only the changed fields are sent (PATCH is partial by contract).
 * The API is the authority on validity — per-field failures are surfaced
 * next to their input.
 */
export function BranchForm({
  mode,
  initial,
  submitting,
  failure,
  onSubmit,
  onCancel,
}: BranchFormProps) {
  const [values, setValues] = useState<Partial<AdminBranchInput>>(() => ({
    branchCode: initial.branchCode ?? "",
    name: initial.name ?? "",
    addressLine: initial.addressLine ?? "",
    district: initial.district ?? "",
    area: initial.area ?? "",
    phone: initial.phone ?? "",
  }));

  const fieldError = (key: keyof AdminBranchInput): string | undefined =>
    failure?.details?.find((detail) => detail.field === key)?.message;

  const set = (key: keyof AdminBranchInput, value: string) =>
    setValues((current) => ({ ...current, [key]: value }));

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const trimmedValues = Object.fromEntries(
      Object.entries(values).map(([key, value]) => [key, String(value ?? "").trim()]),
    ) as Partial<AdminBranchInput>;
    onSubmit(trimmedValues);
  };

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{mode === "create" ? "Create branch" : "Edit branch"}</DialogTitle>
        <DialogDescription>
          {mode === "create"
            ? "A new branch starts active and immediately usable for bookings and operator assignment."
            : "Information only — activation is changed with the separate status control."}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          {FIELDS.map((field) => {
            const id = `branch-${field.key}`;
            const message = fieldError(field.key);
            return (
              <div
                key={field.key}
                className={field.key === "addressLine" ? "space-y-1.5 sm:col-span-2" : "space-y-1.5"}
              >
                <Label htmlFor={id}>{FIELD_LABELS[field.key]}</Label>
                <Input
                  id={id}
                  name={field.key}
                  value={values[field.key] ?? ""}
                  placeholder={field.placeholder}
                  disabled={submitting}
                  aria-invalid={Boolean(message)}
                  onChange={(event) => set(field.key, event.target.value)}
                />
                {field.hint ? (
                  <p className="text-xs text-muted-foreground">{field.hint}</p>
                ) : null}
                {message ? <p className="text-xs text-destructive">{message}</p> : null}
              </div>
            );
          })}
        </div>

        {failure && !failure.details?.length ? (
          <Alert variant="destructive">
            <AlertTriangle />
            <AlertTitle>{mode === "create" ? "Couldn't create the branch" : "Couldn't save the branch"}</AlertTitle>
            <AlertDescription className="space-y-1">
              <p>{failure.message}</p>
              {failure.requestId ? (
                <p className="text-xs opacity-80">Reference: {failure.requestId}</p>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : failure && failure.details?.length ? (
          <p className="text-xs text-muted-foreground">
            {failure.message}
            {failure.requestId ? ` · Reference: ${failure.requestId}` : ""}
          </p>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={submitting} onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? "Saving…" : mode === "create" ? "Create branch" : "Save changes"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
