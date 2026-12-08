"use client";

import { useState } from "react";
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
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  OPERATOR_ACTION_DESCRIPTIONS,
  operatorActionLabel,
  operatorFailureReasonOptions,
  type OperatorAction,
  type OperatorListItem,
} from "@/lib/operator-display";
import { parcelStatusLabel } from "@/lib/parcel-display";

export interface OperatorActionBody {
  note?: string;
  reason?: string;
}

interface OperatorActionDialogProps {
  /** The row the action targets; `null` closes the dialog. */
  row: OperatorListItem | null;
  action: OperatorAction | null;
  submitting: boolean;
  /** Failure from the last submit — shown inside the dialog, keep it open. */
  error: string | null;
  requestId?: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (body: OperatorActionBody) => void;
}

const NOTE_MAX = 500;

/**
 * Confirmation dialog for the six operator transitions (§5.10). The `fail`
 * action additionally requires a reason from the approved enum; every other
 * action accepts an optional private note. Mounted content is unmounted on
 * close, so note/reason state resets between opens for free.
 */
export function OperatorActionDialog({
  row,
  action,
  submitting,
  error,
  requestId,
  onOpenChange,
  onSubmit,
}: OperatorActionDialogProps) {
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");

  const open = row !== null && action !== null;
  const label = action ? operatorActionLabel(action) : "";
  const needsReason = action === "fail";
  const reasonReady = !needsReason || reason !== "";
  const noteReady = note.trim().length <= NOTE_MAX;

  const close = (nextOpen: boolean) => {
    if (!nextOpen && submitting) return;
    onOpenChange(nextOpen);
  };

  const submit = () => {
    if (!reasonReady || !noteReady || submitting) return;
    const trimmedNote = note.trim();
    onSubmit({
      ...(needsReason ? { reason } : {}),
      ...(trimmedNote ? { note: trimmedNote } : {}),
    });
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent showCloseButton={!submitting}>
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>
            {row ? (
              <>
                <span className="font-mono">{row.trackingId}</span>
                {" — currently "}
                {parcelStatusLabel(row.status).toLowerCase()}.
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">
          {action ? OPERATOR_ACTION_DESCRIPTIONS[action] : null}
        </p>

        {needsReason ? (
          <div className="space-y-1.5">
            <Label htmlFor="fail-reason">Failure reason (required)</Label>
            <Select
              id="fail-reason"
              value={reason}
              disabled={submitting}
              onChange={(event) => setReason(event.target.value)}
            >
              <option value="">Choose a reason…</option>
              {operatorFailureReasonOptions().map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="action-note">
            Note <span className="text-muted-foreground">(optional, private)</span>
          </Label>
          <Textarea
            id="action-note"
            value={note}
            disabled={submitting}
            maxLength={NOTE_MAX}
            placeholder="Counter observation for the internal history — customers never see this."
            onChange={(event) => setNote(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">{note.length}/{NOTE_MAX}</p>
        </div>

        {error ? (
          <Alert variant="destructive">
            <AlertTriangle />
            <AlertTitle>Couldn&apos;t record this update</AlertTitle>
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
            disabled={submitting || !reasonReady || !noteReady}
            onClick={submit}
          >
            {submitting ? "Saving…" : `Confirm ${label.toLowerCase()}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
