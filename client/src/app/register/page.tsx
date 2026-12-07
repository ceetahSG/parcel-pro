import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/auth/register-form";
import { Skeleton } from "@/components/ui/skeleton";
import { getPublicAuthConfig, getServerSessionState } from "@/lib/auth-server";
import { roleHomePath } from "@/lib/auth-types";

export const metadata: Metadata = {
  title: "Create Account",
};

async function RegisterContent() {
  const [sessionState, authConfig] = await Promise.all([
    getServerSessionState(),
    getPublicAuthConfig(),
  ]);

  if (sessionState.status === "authenticated") {
    redirect(roleHomePath(sessionState.user.role));
  }

  if (sessionState.status === "inactive") {
    redirect("/account-suspended");
  }

  return <RegisterForm googleEnabled={authConfig.googleEnabled} />;
}

export default function RegisterPage() {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-12">
      <Suspense fallback={<Skeleton className="h-[520px] w-full max-w-md rounded-xl" />}>
        <RegisterContent />
      </Suspense>
    </div>
  );
}
