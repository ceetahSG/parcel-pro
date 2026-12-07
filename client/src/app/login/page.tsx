import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { Skeleton } from "@/components/ui/skeleton";
import { getPublicAuthConfig, getServerSessionState } from "@/lib/auth-server";
import { roleHomePath } from "@/lib/auth-types";

export const metadata: Metadata = {
  title: "Sign in",
};

async function LoginContent({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const [sessionState, authConfig, params] = await Promise.all([
    getServerSessionState(),
    getPublicAuthConfig(),
    searchParams,
  ]);

  if (sessionState.status === "authenticated") {
    redirect(roleHomePath(sessionState.user.role));
  }

  if (sessionState.status === "inactive") {
    redirect("/account-suspended");
  }

  const initialError =
    params.error === "oauth_failed"
      ? "Google sign-in could not be completed. Note that staff accounts must sign in with email and password."
      : null;

  return (
    <LoginForm
      googleEnabled={authConfig.googleEnabled}
      initialError={initialError}
    />
  );
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-12">
      <Suspense fallback={<Skeleton className="h-[420px] w-full max-w-md rounded-xl" />}>
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
