import type { Metadata } from "next";
import { BookingForm } from "@/components/booking/booking-form";
import { requireServerAuth } from "@/lib/auth-server";

export const metadata: Metadata = {
  title: "Book a Parcel",
  description:
    "Send a new parcel: sender and receiver details, branch selection and a live delivery charge.",
};

/**
 * Protected customer route. The server-side guard is the authoritative check
 * (fresh session + account status + role against the API); the Express API
 * independently re-enforces CUSTOMER on every booking request.
 */
export default async function BookParcelPage() {
  const { user } = await requireServerAuth(["CUSTOMER"]);

  return (
    <BookingForm user={{ name: user.name, phone: user.phone }} />
  );
}
