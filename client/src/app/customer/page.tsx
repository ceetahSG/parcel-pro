import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Customer Dashboard",
};

export default function CustomerDashboardPage() {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Customer Account Ready</CardTitle>
          <CardDescription>
            Your session and role authorization are verified by the Express API.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-muted-foreground">
          <p>
            Parcel booking, shipment tracking and payment workflows will be
            available here in the upcoming phases.
          </p>
          <Link
            href="/profile"
            className={buttonVariants({ variant: "default", size: "sm" })}
          >
            Manage profile details
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
