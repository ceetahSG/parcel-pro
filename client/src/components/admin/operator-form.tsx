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
import { Select } from "@/components/ui/select";

export interface OperatorFormFailure {
  message: string;
  requestId?: string;
  details?: Array<{ field?: string; message: string }>;
}

export interface OperatorBranchOption {
  id: string;
  branchCode: string;
  name: string;
  status?: string;
}

interface OperatorFormProps {
  mode: "create" | "edit-branch";
  /** Prefilled values for the branch reassignment mode. */
  initial?: { name?: string; branchId?: string };
  branches: OperatorBranchOption[];
  submitting: boolean;
  failure: OperatorFormFailure | null;
  onSubmit: (values: {
    name?: string;
    email?: string;
    password?: string;
    phone?: string;
    employeeId?: string;
    branchId?: string;
  }) => void;
  onCancel: () => void;
}

/**
 * Operator creation (admin-only — there is no self-registration path) and
 * branch reassignment. Exactly one branch per operator is enforced by the
 * API (`branchId` is required on create, optional on PATCH); only ACTIVE
 * branches are offered here because the API rejects inactive assignments
 * with 400 BRANCH_UNAVAILABLE.
 */
export function OperatorForm({
  mode,
  initial,
  branches,
  submitting,
  failure,
  onSubmit,
  onCancel,
}: OperatorFormProps) {
  const [values, setValues] = useState({
    name: initial?.name ?? "",
    email: "",
    password: "",
    phone: "",
    employeeId: "",
    branchId: initial?.branchId ?? "",
  });

  const fieldError = (key: string): string | undefined =>
    failure?.details?.find((detail) => detail.field === key)?.message;

  const set = (key: keyof typeof values, value: string) =>
    setValues((current) => ({ ...current, [key]: value }));

  // Only ACTIVE branches are offered — the API rejects inactive
  // assignments with 400 BRANCH_UNAVAILABLE.
  const activeBranches = branches.filter((branch) => branch.status !== "INACTIVE");
  const creating = mode === "create";
  const ready = creating
    ? values.name.trim().length >= 2 &&
      values.email.trim().length > 0 &&
      values.password.length >= 8 &&
      values.branchId !== ""
    : values.branchId !== "" && values.branchId !== initial?.branchId;

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !ready) return;
    if (creating) {
      onSubmit({
        name: values.name.trim(),
        email: values.email.trim(),
        password: values.password,
        ...(values.phone.trim() ? { phone: values.phone.trim() } : {}),
        ...(values.employeeId.trim() ? { employeeId: values.employeeId.trim() } : {}),
        branchId: values.branchId,
      });
      return;
    }
    onSubmit({ branchId: values.branchId });
  };

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>
          {creating ? "Create operator" : `Reassign operator${initial?.name ? ` — ${initial.name}` : ""}`}
        </DialogTitle>
        <DialogDescription>
          {creating
            ? "Operators are provisioned through the platform's auth system with the OPERATOR role — credentials are never shown again after creation."
            : "An operator always belongs to exactly one branch; the new branch must be active."}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={submit} className="space-y-3">
        {creating ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="operator-name">Full name</Label>
              <Input
                id="operator-name"
                value={values.name}
                disabled={submitting}
                aria-invalid={Boolean(fieldError("name"))}
                onChange={(event) => set("name", event.target.value)}
              />
              {fieldError("name") ? (
                <p className="text-xs text-destructive">{fieldError("name")}</p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="operator-email">Email</Label>
              <Input
                id="operator-email"
                type="email"
                value={values.email}
                disabled={submitting}
                aria-invalid={Boolean(fieldError("email"))}
                onChange={(event) => set("email", event.target.value)}
              />
              {fieldError("email") ? (
                <p className="text-xs text-destructive">{fieldError("email")}</p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="operator-password">Password</Label>
              <Input
                id="operator-password"
                type="password"
                autoComplete="new-password"
                value={values.password}
                disabled={submitting}
                aria-invalid={Boolean(fieldError("password"))}
                onChange={(event) => set("password", event.target.value)}
              />
              <p className="text-xs text-muted-foreground">At least 8 characters.</p>
              {fieldError("password") ? (
                <p className="text-xs text-destructive">{fieldError("password")}</p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="operator-phone">
                Phone <span className="text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="operator-phone"
                value={values.phone}
                disabled={submitting}
                placeholder="01712345678"
                onChange={(event) => set("phone", event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="operator-employee-id">
                Employee ID <span className="text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="operator-employee-id"
                value={values.employeeId}
                disabled={submitting}
                placeholder="OPR-001"
                onChange={(event) => set("employeeId", event.target.value)}
              />
            </div>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="operator-branch">Branch (required)</Label>
          <Select
            id="operator-branch"
            value={values.branchId}
            disabled={submitting}
            aria-invalid={Boolean(fieldError("branchId"))}
            onChange={(event) => set("branchId", event.target.value)}
          >
            <option value="">Choose an active branch…</option>
            {activeBranches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.branchCode} — {branch.name}
              </option>
            ))}
          </Select>
          <p className="text-xs text-muted-foreground">
            {activeBranches.length === 0
              ? "No active branches available — activate a branch first."
              : "Only active branches can be assigned."}
          </p>
          {fieldError("branchId") ? (
            <p className="text-xs text-destructive">{fieldError("branchId")}</p>
          ) : null}
        </div>

        {failure && !failure.details?.length ? (
          <Alert variant="destructive">
            <AlertTriangle />
            <AlertTitle>{creating ? "Couldn't create the operator" : "Couldn't reassign the branch"}</AlertTitle>
            <AlertDescription className="space-y-1">
              <p>{failure.message}</p>
              {failure.requestId ? (
                <p className="text-xs opacity-80">Reference: {failure.requestId}</p>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : failure ? (
          <p className="text-xs text-muted-foreground">
            {failure.message}
            {failure.requestId ? ` · Reference: ${failure.requestId}` : ""}
          </p>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={submitting} onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting || !ready}>
            {submitting ? "Saving…" : creating ? "Create operator" : "Save branch"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
