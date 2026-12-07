"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { useAuth } from "./auth-provider";

interface LogoutButtonProps {
  variant?: "default" | "outline" | "secondary" | "ghost" | "destructive" | "link";
  size?: "default" | "sm" | "lg" | "xs";
  className?: string;
  redirectTo?: string;
}

export function LogoutButton({
  variant = "outline",
  size = "sm",
  className,
  redirectTo = "/login",
}: LogoutButtonProps) {
  const [isPending, setIsPending] = useState(false);
  const router = useRouter();
  const { refresh } = useAuth();

  const handleLogout = async () => {
    setIsPending(true);
    try {
      await authClient.signOut();
      await refresh();
      router.replace(redirectTo);
      router.refresh();
    } finally {
      setIsPending(false);
    }
  };

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      disabled={isPending}
      onClick={handleLogout}
    >
      {isPending ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <LogOut className="size-4" />
      )}
      <span>{isPending ? "Signing out..." : "Sign out"}</span>
    </Button>
  );
}
