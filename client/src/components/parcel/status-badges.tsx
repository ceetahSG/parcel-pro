import { Badge } from "@/components/ui/badge";
import {
  parcelStatusLabel,
  parcelStatusTone,
  paymentMethodLabel,
  paymentStatusLabel,
  paymentStatusTone,
} from "@/lib/parcel-display";
import { cn } from "cn";

/** Parcel status pill — shared by the list, detail header and timeline. */
export function ParcelStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  return (
    <Badge variant={parcelStatusTone(status)} className={cn(className)}>
      {parcelStatusLabel(status)}
    </Badge>
  );
}

/** Parcel payment status pill (UNPAID / PAID / …). */
export function PaymentStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  return (
    <Badge variant={paymentStatusTone(status)} className={cn(className)}>
      {paymentStatusLabel(status)}
    </Badge>
  );
}

/** Payment method pill (Prepaid / Cash on delivery). */
export function PaymentMethodBadge({
  method,
  className,
}: {
  method: string;
  className?: string;
}) {
  return (
    <Badge variant="outline" className={cn(className)}>
      {paymentMethodLabel(method)}
    </Badge>
  );
}
