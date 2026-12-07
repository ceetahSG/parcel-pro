import Link from "next/link";
import type { ReactNode } from "react";
import { Building2, LayoutDashboard, ShieldCheck, User } from "lucide-react";
import { LogoutButton } from "@/components/auth/logout-button";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { roleHomePath, roleLabel, type AuthUser } from "@/lib/auth-types";
import { cn } from "cn";

interface ProtectedShellProps {
  user: AuthUser;
  title: string;
  subtitle: string;
  children: ReactNode;
}

export function ProtectedShell({
  user,
  title,
  subtitle,
  children,
}: ProtectedShellProps) {
  const homePath = roleHomePath(user.role);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6">
      <div className="flex flex-col justify-between gap-4 border-b pb-6 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            <Badge variant="secondary">{roleLabel(user.role)}</Badge>
            <Badge variant="outline" className="gap-1">
              <ShieldCheck className="size-3" />
              {user.accountStatus}
            </Badge>
            {user.branchId && (
              <Badge variant="outline" className="gap-1 font-mono">
                <Building2 className="size-3" />
                Branch {user.branchId}
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={homePath}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            <LayoutDashboard className="size-4" />
            <span>Overview</span>
          </Link>
          <Link
            href="/profile"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            <User className="size-4" />
            <span>Profile</span>
          </Link>
          <LogoutButton />
        </div>
      </div>

      {children}
    </div>
  );
}
