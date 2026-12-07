import type { Metadata } from "next";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { LogoutButton } from "@/components/auth/logout-button";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Account Suspended",
};

export default function AccountSuspendedPage() {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2 text-destructive">
            <ShieldAlert className="size-5" />
            <CardTitle>Account Inactive</CardTitle>
          </div>
          <CardDescription>
            Your ParcelPro account has been suspended or deactivated by an administrator.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          All active sessions have been revoked. If you believe this is a mistake,
          please contact your ParcelPro administrator.
        </CardContent>
        <CardFooter className="flex justify-between gap-2">
          <Link
            href="/"
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            Back to home
          </Link>
          <LogoutButton redirectTo="/login" />
        </CardFooter>
      </Card>
    </div>
  );
}
