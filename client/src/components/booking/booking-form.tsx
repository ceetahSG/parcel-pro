"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/api-client";
import {
  BD_DIVISIONS,
  activeBranches,
  branchIdOf,
  buildBookingPayload,
  describeQuoteError,
  districtSuggestions,
  formatPoisha,
  initialBookingForm,
  mapBookingServerError,
  resolveIdempotencyKey,
  toGrams,
  toPoisha,
  totalDuePoisha,
  validateBookingForm,
  type BookingField,
  type BookingFieldErrors,
  type BookingFormState,
  type BookingResponse,
  type FeeQuoteResponse,
  type IdempotencyAttempt,
  type PaymentMethod,
} from "@/lib/booking";
import { branchDisplayName, type PublicBranch } from "@/lib/user-display";
import { cn } from "cn";

interface BookingFormProps {
  /** Fresh profile values from the server session (sender pre-fill only). */
  user: { name: string; phone: string | null };
}

type Step = "form" | "review" | "success";
type QuoteStatus = "idle" | "loading" | "ready" | "error";
type BranchesStatus = "loading" | "ready" | "error";

interface SubmitError {
  message: string;
  code: string;
  requestId?: string;
}

const PAYMENT_COPY: Record<
  PaymentMethod,
  { title: string; description: string }
> = {
  PREPAID: {
    title: "Prepaid",
    description: "Settle the delivery charge separately after booking.",
  },
  COD: {
    title: "Cash on delivery",
    description: "The product amount is collected in cash from the receiver.",
  },
};

const branchOptionLabel = (branch: PublicBranch): string => {
  const name = branchDisplayName(branch);
  const place = [branch.area, branch.district].filter(Boolean).join(", ");
  return place ? `${name} — ${place}` : name;
};

// ---------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------

interface FieldProps {
  id: BookingField;
  label: string;
  error?: string;
  hint?: string;
  optional?: boolean;
  className?: string;
  children: (a11y: {
    "aria-invalid"?: boolean;
    "aria-describedby"?: string;
  }) => ReactNode;
}

function Field({
  id,
  label,
  error,
  hint,
  optional,
  className,
  children,
}: FieldProps) {
  return (
    <div className={className}>
      <Label htmlFor={id}>
        {label}
        {optional ? (
          <span className="text-xs font-normal text-muted-foreground">
            {" "}
            (optional)
          </span>
        ) : null}
      </Label>
      <div className="mt-1.5">
        {children({
          "aria-invalid": error ? true : undefined,
          "aria-describedby": error ? `${id}-error` : undefined,
        })}
      </div>
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-xs text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

function Section({
  step,
  title,
  description,
  children,
}: {
  step: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          Section {step} — {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        {children}
      </CardContent>
    </Card>
  );
}

function SummaryBlock({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("rounded-xl border bg-muted/30 p-4", className)}>
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </h3>
      <div className="mt-2 space-y-1.5 text-sm">{children}</div>
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium break-words">{value}</span>
    </div>
  );
}

function FeeBreakdown({
  quote,
  paymentMethod,
  codPoisha,
}: {
  quote: FeeQuoteResponse;
  paymentMethod: PaymentMethod;
  codPoisha: number;
}) {
  const showCod = paymentMethod === "COD";
  const total = totalDuePoisha(quote.deliveryFeePoisha, showCod ? codPoisha : 0);

  return (
    <div className="space-y-3">
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Billable weight</dt>
          <dd className="font-medium tabular-nums">
            {quote.billableWeightKg} kg
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">
            Base fee ({quote.isDhakaToDhaka ? "Dhaka to Dhaka" : "outside Dhaka"})
          </dt>
          <dd className="tabular-nums">{formatPoisha(quote.baseFeePoisha)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">
            Extra weight ({quote.extraKg} kg ×{" "}
            {formatPoisha(quote.extraKgFeePoisha)})
          </dt>
          <dd className="tabular-nums">{formatPoisha(quote.extraFeePoisha)}</dd>
        </div>
        <Separator />
        <div className="flex justify-between gap-4">
          <dt className="font-medium">Delivery charge</dt>
          <dd className="font-medium tabular-nums">
            {formatPoisha(quote.deliveryFeePoisha)}
          </dd>
        </div>
        {showCod ? (
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Product amount (COD)</dt>
            <dd className="tabular-nums">{formatPoisha(codPoisha)}</dd>
          </div>
        ) : null}
        <div className="flex justify-between gap-4">
          <dt className="font-semibold">Total due</dt>
          <dd className="font-semibold tabular-nums">{formatPoisha(total)}</dd>
        </div>
      </dl>
      <p className="text-xs text-muted-foreground">
        Quoted by the pricing service. The server recalculates this charge when
        you book — the frontend never sets the price.
      </p>
    </div>
  );
}

function ErrorAlert({ error }: { error: SubmitError | null }) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertCircle className="size-4" />
      <AlertTitle>Booking failed</AlertTitle>
      <AlertDescription>
        {error.message}
        {error.code === "UNAUTHENTICATED" ? (
          <>
            {" "}
            <Link
              href="/login"
              className="font-medium underline underline-offset-2"
            >
              Sign in again
            </Link>
          </>
        ) : null}
        {error.code === "ACCOUNT_INACTIVE" ? (
          <>
            {" "}
            <Link
              href="/account-suspended"
              className="font-medium underline underline-offset-2"
            >
              Account status
            </Link>
          </>
        ) : null}
        {error.requestId ? (
          <span className="mt-1 block text-xs opacity-70">
            Reference: {error.requestId}
          </span>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

// ---------------------------------------------------------------------------
// Booking form
// ---------------------------------------------------------------------------

export function BookingForm({ user }: BookingFormProps) {
  const [step, setStep] = useState<Step>("form");
  const [form, setForm] = useState<BookingFormState>(() =>
    initialBookingForm(user),
  );
  const [errors, setErrors] = useState<BookingFieldErrors>({});
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<BookingResponse | null>(null);

  // Branches (public endpoint; only ACTIVE rows are offered).
  const [branches, setBranches] = useState<PublicBranch[]>([]);
  const [branchesStatus, setBranchesStatus] = useState<BranchesStatus>("loading");
  const [branchesAttempt, setBranchesAttempt] = useState(0);

  // Fee quote (public pricing endpoint; never computed locally).
  const [quote, setQuote] = useState<FeeQuoteResponse | null>(null);
  const [quoteKey, setQuoteKey] = useState("");
  const [quoteStatus, setQuoteStatus] = useState<QuoteStatus>("idle");
  const [quoteMessage, setQuoteMessage] = useState<string | null>(null);
  const [quoteErrorField, setQuoteErrorField] = useState<BookingField | null>(
    null,
  );
  const [quoteErrorKey, setQuoteErrorKey] = useState("");
  const [quoteAttempt, setQuoteAttempt] = useState(0);

  // Same Idempotency-Key only while the payload is unchanged (api-design §8.1).
  const attemptRef = useRef<IdempotencyAttempt | null>(null);

  const originBranchId = form.originBranchId;
  const destinationBranchId = form.destinationBranchId;
  const weightGrams = toGrams(form.weightKg);
  const quotableKey =
    originBranchId && destinationBranchId && weightGrams !== null
      ? `${originBranchId}|${destinationBranchId}|${weightGrams}`
      : "";

  const currentQuote =
    quoteStatus === "ready" && quote && quoteKey === quotableKey && quotableKey
      ? quote
      : null;
  const currentQuoteError =
    quoteStatus === "error" && quoteErrorKey === quotableKey && quotableKey
      ? quoteMessage
      : null;
  const showQuoteLoading =
    quotableKey !== "" && !currentQuote && !currentQuoteError;
  const codPoisha =
    form.paymentMethod === "COD" ? (toPoisha(form.codAmountTaka) ?? 0) : 0;

  const districtOptions = useMemo(
    () => districtSuggestions(branches),
    [branches],
  );

  const update = <K extends keyof BookingFormState>(
    key: K,
    value: BookingFormState[K],
  ): void => {
    setForm((previous) => ({ ...previous, [key]: value }));
    setErrors((previous) => {
      if (!previous[key]) return previous;
      const next: BookingFieldErrors = { ...previous };
      delete next[key];
      return next;
    });
  };

  // Load active branches once (with retry support).
  useEffect(() => {
    void branchesAttempt; // re-run trigger for the retry button
    let cancelled = false;
    const controller = new AbortController();
    apiFetch<PublicBranch[]>("/api/v1/public/branches", {
      signal: controller.signal,
    })
      .then((data) => {
        if (cancelled) return;
        setBranches(activeBranches(data));
        setBranchesStatus("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setBranchesStatus("error");
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [branchesAttempt]);

  // Recalculate the fee when either branch or the weight changes (debounced;
  // stale responses are aborted and stale quotes are never displayed — every
  // render path compares the held quote's key against the current inputs).
  useEffect(() => {
    void quoteAttempt; // re-run trigger for the retry button
    if (!quotableKey) return;

    const [keyOrigin, keyDestination, keyWeight] = quotableKey.split("|");
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setQuoteStatus("loading");
      apiFetch<FeeQuoteResponse>("/api/v1/public/fee-quotes", {
        method: "POST",
        body: JSON.stringify({
          originBranchId: keyOrigin,
          destinationBranchId: keyDestination,
          weightGrams: Number(keyWeight),
        }),
        signal: controller.signal,
      })
        .then((data) => {
          if (controller.signal.aborted) return;
          setQuote(data);
          setQuoteKey(quotableKey);
          setQuoteStatus("ready");
          setQuoteMessage(null);
          setQuoteErrorField(null);
          setQuoteErrorKey("");
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          const info = describeQuoteError(error);
          const field = info.field;
          setQuote(null);
          setQuoteKey("");
          setQuoteStatus("error");
          setQuoteMessage(info.message);
          setQuoteErrorField(field ?? null);
          setQuoteErrorKey(quotableKey);
          if (field) {
            setErrors((previous) => ({ ...previous, [field]: info.message }));
          }
        });
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [quotableKey, quoteAttempt]);

  const focusField = (field: BookingField): void => {
    // Discrete-event state updates flush before the next frame, so the form
    // step is already committed when the focus lands.
    requestAnimationFrame(() => document.getElementById(field)?.focus());
  };

  const firstFieldOf = (fieldErrors: BookingFieldErrors): BookingField | null =>
    (Object.keys(fieldErrors) as BookingField[]).find(
      (key) => key !== "form",
    ) ?? null;

  const handleReview = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setSubmitError(null);

    const fieldErrors = validateBookingForm(form);
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      const first = firstFieldOf(fieldErrors);
      if (first) focusField(first);
      else window.scrollTo({ top: 0 });
      return;
    }

    if (!currentQuote) {
      setErrors({
        form: showQuoteLoading
          ? "The delivery charge is still calculating — wait a moment, then review again."
          : (currentQuoteError ??
            "The delivery charge couldn't be calculated — fix the issue above, then review again."),
      });
      window.scrollTo({ top: 0 });
      return;
    }

    setErrors({});
    setStep("review");
    window.scrollTo({ top: 0 });
  };

  const submitBooking = async (): Promise<void> => {
    if (isSubmitting) return;
    const payload = buildBookingPayload(form);
    const attempt = resolveIdempotencyKey(payload, attemptRef.current, () =>
      crypto.randomUUID(),
    );
    attemptRef.current = attempt;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const booking = await apiFetch<BookingResponse>("/api/v1/parcels", {
        method: "POST",
        body: JSON.stringify(payload),
        headers: { "Idempotency-Key": attempt.key },
      });
      setResult(booking);
      setErrors({});
      setStep("success");
      window.scrollTo({ top: 0 });
    } catch (error) {
      const mapped = mapBookingServerError(error);
      setSubmitError({
        message: mapped.message,
        code: mapped.code,
        requestId: mapped.requestId,
      });
      if (Object.keys(mapped.fieldErrors).length > 0) {
        setErrors(mapped.fieldErrors);
        setStep("form");
        window.scrollTo({ top: 0 });
        const first = firstFieldOf(mapped.fieldErrors);
        if (first) focusField(first);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const backToForm = (): void => {
    setSubmitError(null);
    setStep("form");
    window.scrollTo({ top: 0 });
  };

  const bookAnother = (): void => {
    setForm(initialBookingForm(user));
    setErrors({});
    setSubmitError(null);
    setResult(null);
    setQuote(null);
    setQuoteKey("");
    setQuoteStatus("idle");
    setQuoteMessage(null);
    setQuoteErrorField(null);
    setQuoteErrorKey("");
    attemptRef.current = null;
    setStep("form");
    window.scrollTo({ top: 0 });
  };

  const branchSelect = (
    id: "originBranchId" | "destinationBranchId",
    label: string,
    placeholder: string,
  ) => (
    <Field
      id={id}
      label={label}
      error={errors[id]}
      hint={
        branchesStatus === "ready" && branches.length === 0
          ? "No active branches are available right now."
          : undefined
      }
    >
      {(a11y) => (
        <Select
          id={id}
          {...a11y}
          value={form[id]}
          disabled={branchesStatus !== "ready"}
          onChange={(event) => update(id, event.target.value)}
        >
          <option value="" disabled>
            {branchesStatus === "loading"
              ? "Loading branches…"
              : branchesStatus === "error"
                ? "Branches failed to load"
                : placeholder}
          </option>
          {branches.map((branch) => {
            const value = branchIdOf(branch);
            return (
              <option key={value} value={value}>
                {branchOptionLabel(branch)}
              </option>
            );
          })}
        </Select>
      )}
    </Field>
  );

  const partyFields = (side: "sender" | "receiver") => {
    const cap = side === "sender" ? "Sender" : "Receiver";
    /** Flat state key for a party field, e.g. "senderName". */
    const k = (field: string): keyof BookingFormState =>
      `${side}${field}` as keyof BookingFormState;
    const err = (field: string): string | undefined => errors[k(field)];

    return (
      <>
        <Field id={k("Name")} label={`${cap} name`} error={err("Name")}>
          {(a11y) => (
            <Input
              id={k("Name")}
              {...a11y}
              value={form[k("Name")]}
              onChange={(event) => update(k("Name"), event.target.value)}
              autoComplete={side === "sender" ? "name" : "off"}
              placeholder="Full name"
            />
          )}
        </Field>
        <Field id={k("Phone")} label="Phone number" error={err("Phone")}>
          {(a11y) => (
            <Input
              id={k("Phone")}
              {...a11y}
              type="tel"
              value={form[k("Phone")]}
              onChange={(event) => update(k("Phone"), event.target.value)}
              autoComplete={side === "sender" ? "tel" : "off"}
              placeholder="01712345678"
            />
          )}
        </Field>
        <Field
          id={k("Address")}
          label="Address"
          error={err("Address")}
          className="sm:col-span-2"
        >
          {(a11y) => (
            <Input
              id={k("Address")}
              {...a11y}
              value={form[k("Address")]}
              onChange={(event) => update(k("Address"), event.target.value)}
              placeholder="House 12, Road 5, Dhanmondi"
            />
          )}
        </Field>
        <Field id={k("District")} label="District" error={err("District")}>
          {(a11y) => (
            <>
              <Input
                id={k("District")}
                {...a11y}
                list={`${side}-districts`}
                value={form[k("District")]}
                onChange={(event) => update(k("District"), event.target.value)}
                placeholder="Dhaka"
              />
              <datalist id={`${side}-districts`}>
                {districtOptions.map((district) => (
                  <option key={district} value={district} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field id={k("Area")} label="Area" error={err("Area")}>
          {(a11y) => (
            <Input
              id={k("Area")}
              {...a11y}
              value={form[k("Area")]}
              onChange={(event) => update(k("Area"), event.target.value)}
              placeholder="Dhanmondi"
            />
          )}
        </Field>
        <Field
          id={k("Division")}
          label="Division"
          error={err("Division")}
          hint="Required by the booking API."
        >
          {(a11y) => (
            <Select
              id={k("Division")}
              {...a11y}
              value={form[k("Division")]}
              onChange={(event) => update(k("Division"), event.target.value)}
            >
              <option value="" disabled>
                Select division
              </option>
              {BD_DIVISIONS.map((division) => (
                <option key={division} value={division}>
                  {division}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </>
    );
  };

  // -------------------------------------------------------------------------
  // Success step
  // -------------------------------------------------------------------------

  if (step === "success" && result) {
    return (
      <div className="space-y-4">
        <Card>
          <CardContent className="space-y-5 text-center">
            <CheckCircle2
              className="mx-auto size-10 text-primary"
              aria-hidden
            />
            <div className="space-y-1">
              <h2 className="text-xl font-semibold tracking-tight">
                Booking confirmed
              </h2>
              <p className="text-sm text-muted-foreground">
                Your parcel has been booked. Keep the Tracking ID to follow its
                journey.
              </p>
            </div>
            <div className="rounded-xl border bg-muted/40 p-4">
              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Tracking ID
              </p>
              <p className="mt-1 font-mono text-lg font-semibold tracking-widest break-all">
                {result.trackingId}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
              <Badge variant="secondary">{result.status}</Badge>
              <Badge variant="outline">{result.paymentStatus}</Badge>
              <span className="text-muted-foreground">
                Total due:{" "}
                <span className="font-medium text-foreground">
                  {formatPoisha(result.totalDuePoisha)}
                </span>
              </span>
            </div>
            {result.estimatedDeliveryDate ? (
              <p className="text-sm text-muted-foreground">
                Estimated delivery:{" "}
                {new Date(result.estimatedDeliveryDate).toLocaleDateString(
                  "en-GB",
                  { day: "numeric", month: "short", year: "numeric" },
                )}
              </p>
            ) : null}
            <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
              <Link
                href={`/track?trackingId=${encodeURIComponent(result.trackingId)}`}
                className={buttonVariants({ variant: "default" })}
              >
                Track this parcel
              </Link>
              <Link
                href="/customer/parcels"
                className={buttonVariants({ variant: "outline" })}
              >
                View my parcels
              </Link>
              <Button type="button" variant="ghost" onClick={bookAnother}>
                Book another parcel
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Review step
  // -------------------------------------------------------------------------

  if (step === "review" && currentQuote) {
    const originOption = branches.find(
      (branch) => branchIdOf(branch) === originBranchId,
    );
    const destinationOption = branches.find(
      (branch) => branchIdOf(branch) === destinationBranchId,
    );

    return (
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Review your booking</CardTitle>
            <CardDescription>
              Check every detail below. Nothing is booked until you confirm.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ErrorAlert error={submitError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <SummaryBlock title="Sender">
                <SummaryRow label="Name" value={form.senderName.trim()} />
                <SummaryRow label="Phone" value={form.senderPhone.trim()} />
                <SummaryRow
                  label="Address"
                  value={`${form.senderAddress.trim()}, ${form.senderArea.trim()}, ${form.senderDistrict.trim()}`}
                />
                <SummaryRow label="Division" value={form.senderDivision.trim()} />
              </SummaryBlock>
              <SummaryBlock title="Receiver">
                <SummaryRow label="Name" value={form.receiverName.trim()} />
                <SummaryRow label="Phone" value={form.receiverPhone.trim()} />
                <SummaryRow
                  label="Address"
                  value={`${form.receiverAddress.trim()}, ${form.receiverArea.trim()}, ${form.receiverDistrict.trim()}`}
                />
                <SummaryRow
                  label="Division"
                  value={form.receiverDivision.trim()}
                />
              </SummaryBlock>
              <SummaryBlock title="Parcel">
                <SummaryRow
                  label="Category"
                  value={form.category.trim() || "—"}
                />
                <SummaryRow label="Description" value={form.description.trim()} />
                <SummaryRow
                  label="Weight"
                  value={`${weightGrams ?? 0} g (${((weightGrams ?? 0) / 1000).toLocaleString()} kg)`}
                />
                <SummaryRow
                  label="Declared value"
                  value={
                    toPoisha(form.declaredValueTaka) !== null
                      ? formatPoisha(toPoisha(form.declaredValueTaka) as number)
                      : "—"
                  }
                />
                <SummaryRow
                  label="Instructions"
                  value={form.deliveryInstructions.trim() || "—"}
                />
              </SummaryBlock>
              <SummaryBlock title="Branches & payment">
                <SummaryRow
                  label="Origin"
                  value={
                    originOption ? branchOptionLabel(originOption) : "—"
                  }
                />
                <SummaryRow
                  label="Destination"
                  value={
                    destinationOption
                      ? branchOptionLabel(destinationOption)
                      : "—"
                  }
                />
                <SummaryRow
                  label="Payment"
                  value={PAYMENT_COPY[form.paymentMethod].title}
                />
                {form.paymentMethod === "COD" ? (
                  <SummaryRow
                    label="COD amount"
                    value={formatPoisha(codPoisha)}
                  />
                ) : null}
              </SummaryBlock>
              <SummaryBlock
                title="Delivery charge"
                className="sm:col-span-2"
              >
                <FeeBreakdown
                  quote={currentQuote}
                  paymentMethod={form.paymentMethod}
                  codPoisha={codPoisha}
                />
              </SummaryBlock>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button
                type="button"
                variant="outline"
                onClick={backToForm}
                disabled={isSubmitting}
                className="sm:w-auto"
              >
                <ArrowLeft aria-hidden />
                Back to edit
              </Button>
              <Button
                type="button"
                onClick={() => void submitBooking()}
                disabled={isSubmitting}
                className="sm:flex-1"
              >
                {isSubmitting ? (
                  <Loader2 className="animate-spin" aria-hidden />
                ) : (
                  <CheckCircle2 aria-hidden />
                )}
                {isSubmitting ? "Booking…" : "Confirm & book"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Form step (Sections A–E)
  // -------------------------------------------------------------------------

  return (
    <div className="space-y-4">
      {errors.form ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertTitle>Cannot continue</AlertTitle>
          <AlertDescription>{errors.form}</AlertDescription>
        </Alert>
      ) : null}
      <ErrorAlert error={submitError} />

      <form noValidate onSubmit={handleReview} className="space-y-4">
        <Section
          step="A"
          title="Sender information"
          description="Who is sending the parcel. Your name and phone are prefilled from your profile."
        >
          {partyFields("sender")}
        </Section>

        <Section
          step="B"
          title="Receiver information"
          description="Who should receive the parcel, and where it is going."
        >
          {partyFields("receiver")}
        </Section>

        <Section
          step="C"
          title="Parcel information"
          description="What you are sending and how it should be handled."
        >
          <Field
            id="category"
            label="Parcel category"
            error={errors.category}
            hint="Free text until the category taxonomy is finalized."
            optional
          >
            {(a11y) => (
              <Input
                id="category"
                {...a11y}
                value={form.category}
                onChange={(event) => update("category", event.target.value)}
                maxLength={50}
                placeholder="e.g. Household goods"
              />
            )}
          </Field>
          <Field
            id="weightKg"
            label="Weight (kg)"
            error={errors.weightKg}
            hint="Billed in whole kilograms, rounded up (1.5 kg → 2 kg)."
          >
            {(a11y) => (
              <Input
                id="weightKg"
                {...a11y}
                type="number"
                inputMode="decimal"
                value={form.weightKg}
                onChange={(event) => update("weightKg", event.target.value)}
                placeholder="1.5"
              />
            )}
          </Field>
          <Field
            id="description"
            label="Description"
            error={errors.description}
            className="sm:col-span-2"
          >
            {(a11y) => (
              <Textarea
                id="description"
                {...a11y}
                value={form.description}
                onChange={(event) => update("description", event.target.value)}
                maxLength={500}
                placeholder="What's inside the parcel?"
              />
            )}
          </Field>
          <Field
            id="declaredValueTaka"
            label="Declared value (৳)"
            error={errors.declaredValueTaka}
            hint="Used for compensation if the parcel is lost or damaged."
            optional
          >
            {(a11y) => (
              <Input
                id="declaredValueTaka"
                {...a11y}
                type="number"
                inputMode="decimal"
                value={form.declaredValueTaka}
                onChange={(event) =>
                  update("declaredValueTaka", event.target.value)
                }
                placeholder="0"
              />
            )}
          </Field>
          <Field
            id="deliveryInstructions"
            label="Delivery instructions"
            error={errors.deliveryInstructions}
            hint="Notes for our delivery team."
            optional
          >
            {(a11y) => (
              <Textarea
                id="deliveryInstructions"
                {...a11y}
                value={form.deliveryInstructions}
                onChange={(event) =>
                  update("deliveryInstructions", event.target.value)
                }
                maxLength={500}
                placeholder="e.g. Call before delivery"
              />
            )}
          </Field>

          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-medium">Payment method</legend>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              {(Object.keys(PAYMENT_COPY) as PaymentMethod[]).map((method) => (
                <label
                  key={method}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-xl border p-4 ring-1 transition-colors",
                    form.paymentMethod === method
                      ? "border-primary ring-primary/40"
                      : "border-border ring-transparent hover:bg-muted/50",
                  )}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value={method}
                    checked={form.paymentMethod === method}
                    onChange={() => update("paymentMethod", method)}
                    className="mt-1 size-4 accent-primary"
                  />
                  <span>
                    <span className="block text-sm font-medium">
                      {PAYMENT_COPY[method].title}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {PAYMENT_COPY[method].description}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {form.paymentMethod === "COD" ? (
              <div className="mt-4">
                <Field
                  id="codAmountTaka"
                  label="Product amount to collect (৳)"
                  error={errors.codAmountTaka}
                  hint="Cash collected from the receiver on delivery. 0 is allowed."
                >
                  {(a11y) => (
                    <Input
                      id="codAmountTaka"
                      {...a11y}
                      type="number"
                      inputMode="decimal"
                      value={form.codAmountTaka}
                      onChange={(event) =>
                        update("codAmountTaka", event.target.value)
                      }
                      placeholder="0"
                      className="max-w-48"
                    />
                  )}
                </Field>
              </div>
            ) : null}
          </fieldset>
        </Section>

        <Section
          step="D"
          title="Branch selection"
          description="Pick-up and delivery branches — only active branches are listed."
        >
          {branchesStatus === "error" ? (
            <div className="sm:col-span-2">
              <Alert variant="destructive">
                <AlertCircle className="size-4" />
                <AlertTitle>Branches unavailable</AlertTitle>
                <AlertDescription>
                  Couldn&apos;t load the branch list.{" "}
                  <button
                    type="button"
                    className="font-medium underline underline-offset-2"
                    onClick={() => setBranchesAttempt((n) => n + 1)}
                  >
                    Try again
                  </button>
                </AlertDescription>
              </Alert>
            </div>
          ) : (
            <>
              {branchSelect(
                "originBranchId",
                "Origin branch",
                "Select origin branch…",
              )}
              {branchSelect(
                "destinationBranchId",
                "Destination branch",
                "Select destination branch…",
              )}
            </>
          )}
        </Section>

        <Section
          step="E"
          title="Delivery charge"
          description="Calculated by our pricing service whenever the branches or weight change."
        >
          <div className="sm:col-span-2">
            {showQuoteLoading ? (
              <div className="space-y-2" aria-hidden>
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-4 w-3/5" />
              </div>
            ) : currentQuote ? (
              <FeeBreakdown
                quote={currentQuote}
                paymentMethod={form.paymentMethod}
                codPoisha={codPoisha}
              />
            ) : currentQuoteError ? (
              quoteErrorField ? (
                // The API named the offending field; the message already
                // appears inline under that input, so avoid repeating it.
                <p className="text-sm text-muted-foreground">
                  Fix the highlighted field to calculate the delivery charge.
                </p>
              ) : (
                <Alert variant="destructive">
                  <AlertCircle className="size-4" />
                  <AlertTitle>Couldn&apos;t calculate the charge</AlertTitle>
                  <AlertDescription>
                    {currentQuoteError}{" "}
                    <button
                      type="button"
                      className="font-medium underline underline-offset-2"
                      onClick={() => setQuoteAttempt((n) => n + 1)}
                    >
                      Try again
                    </button>
                  </AlertDescription>
                </Alert>
              )
            ) : (
              <p className="text-sm text-muted-foreground">
                Select both branches and enter the weight to see the delivery
                charge.
              </p>
            )}
          </div>
        </Section>

        <div className="flex justify-end">
          <Button type="submit" className="w-full sm:w-auto">
            Review booking
          </Button>
        </div>
      </form>
    </div>
  );
}
