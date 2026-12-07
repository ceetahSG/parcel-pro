import Link from "next/link";
import { ArrowRight, ShieldCheck, Truck, UserCheck } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function Home() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-12 px-4 py-16 sm:px-6">
      <div className="mx-auto max-w-2xl text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          Bangla Express Courier Ltd.
        </p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">
          ParcelPro Courier Platform
        </h1>
        <p className="mt-4 text-base leading-7 text-muted-foreground sm:text-lg">
          Manage parcel bookings, branch operations and system oversight with
          role-based access control backed by Better Auth and Express.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/login"
            className={buttonVariants({ variant: "default", size: "lg" })}
          >
            <span>Sign in</span>
            <ArrowRight className="size-4" />
          </Link>
          <Link
            href="/register"
            className={buttonVariants({ variant: "outline", size: "lg" })}
          >
            Create customer account
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <UserCheck className="size-4 text-primary" />
              Customer Portal
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Self-registration via email/password or Google OAuth with profile management.
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Truck className="size-4 text-primary" />
              Branch Operations
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Admin-provisioned operator accounts scoped strictly to their assigned active branch.
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-4 text-primary" />
              Enforced Security
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            HttpOnly session cookies, immediate suspension revocation and backend RBAC guards.
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
