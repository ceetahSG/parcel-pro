import { Suspense } from "react";
import type { Metadata } from "next";
import { ProfileCard } from "@/components/auth/profile-card";
import { ProtectedShell } from "@/components/layout/protected-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { requireServerAuth } from "@/lib/auth-server";

export const metadata: Metadata = {
  title: "Profile",
};

async function ProfileContent() {
  const { user } = await requireServerAuth();

  return (
    <ProtectedShell
      user={user}
      title="Account Profile"
      subtitle="View your account role and update your personal contact information."
    >
      <ProfileCard initialUser={user} />
    </ProtectedShell>
  );
}

export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
          <Skeleton className="h-96 w-full rounded-xl" />
        </div>
      }
    >
      <ProfileContent />
    </Suspense>
  );
}
