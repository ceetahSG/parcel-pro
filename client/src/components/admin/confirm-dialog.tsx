"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  /** Defaults to "Confirm". */
  confirmLabel?: string;
  destructive?: boolean;
  /**
   * When set, a required reason field is rendered and passed to
   * `onConfirm` (the admin status endpoints require one).
   */
  reasonLabel?: string;
  /** Extra context rows (affected record summary …). */
  children?: ReactNode;
  submitting: boolean;
  /** Failure from the last submit — shown inside the dialog, keep it open. */
  error: string | null;
  requestId?: string;
  onConfirm: (reason?: string) => void;
  onOpenChange: (open: boolean) => void;
}

const REASON_MIN = 3;
const REASON_MAX = 300;

/**
 * Confirmation dialog for sensitive admin actions (status changes, branch
 * activation). Key the component by its target row so the reason field
 * resets between targets — same pattern as OperatorActionDialog.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  destructive = false,
  reasonLabel,
  children,
  submitting,
  error,
  requestId,
  onConfirm,
  onOpenChange,
}: ConfirmDialogProps) {
  const [reason, setReason] = useState("");
  const needsReason = Boolean(reasonLabel);
  const reasonReady =
    !needsReason || (reason.trim().length >= REASON_MIN && reason.trim().length <= REASON_MAX);

  const close = (nextOpen: boolean) => {
    if (!nextOpen && submitting) return;
    if (!nextOpen) setReason("");
    onOpenChange(nextOpen);
  };

  const submit = () => {
    if (!reasonReady || submitting) return;
    onConfirm(needsReason ? reason.trim() : undefined);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent showCloseButton={!submitting}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {children}

        {reasonLabel ? (
          <div className="space-y-1.5">
            <Label htmlFor="confirm-reason">{reasonLabel} (required)</Label>
            <Input
              id="confirm-reason"
              value={reason}
              disabled={submitting}
              maxLength={REASON_MAX}
              placeholder="Why is this change being made?"
              aria-invalid={reason.length > 0 && !reasonReady}
              onChange={(event) => setReason(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {reason.length}/{REASON_MAX}
              {reason.length > 0 && !reasonReady ? (
                <span className="text-destructive"> — at least {REASON_MIN} characters.</span>
              ) : null}
            </p>
          </div>
        ) : null}

        {error ? (
          <Alert variant="destructive">
            <AlertTriangle />
            <AlertTitle>Couldn&apos;t save this change</AlertTitle>
            <AlertDescription className="space-y-1">
              <p>{error}</p>
              {requestId ? (
                <p className="text-xs opacity-80">Reference: {requestId}</p>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => close(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant={destructive ? "destructive" : "default"}
            disabled={submitting || !reasonReady}
            onClick={submit}
          >
            {submitting ? "Saving…" : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
