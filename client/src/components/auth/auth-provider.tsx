"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import { authClient } from "@/lib/auth-client";
import type { AuthSessionMeta, AuthUser } from "@/lib/auth-types";

interface AuthContextValue {
  user: AuthUser | null;
  session: AuthSessionMeta | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  inactiveMessage: string | null;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data: betterAuthSession, isPending } = authClient.useSession();
  const router = useRouter();
  // No usePathname here on purpose: a root-layout URL read can't be
  // prerendered and would fail instant-navigation validation for every
  // dynamic route. The current path is only needed inside browser-only
  // callbacks below, where `window.location` is available.

  const [verifiedState, setVerifiedState] = useState<{
    sessionId: string;
    user: AuthUser | null;
    session: AuthSessionMeta | null;
    inactiveMessage: string | null;
  } | null>(null);

  const betterAuthSessionId = betterAuthSession?.session?.id ?? null;
  const hasBetterAuthUser = Boolean(betterAuthSession?.user && betterAuthSessionId);

  const refresh = useCallback(async () => {
    try {
      const result = await apiFetch<{ user: AuthUser; session: AuthSessionMeta }>(
        "/api/v1/auth/session",
      );
      setVerifiedState({
        sessionId: result.session.id,
        user: result.user,
        session: result.session,
        inactiveMessage: null,
      });
    } catch (error) {
      const inactiveMsg =
        error instanceof ApiClientError && error.code === "ACCOUNT_INACTIVE"
          ? error.message
          : null;

      setVerifiedState({
        sessionId: betterAuthSessionId ?? "none",
        user: null,
        session: null,
        inactiveMessage: inactiveMsg,
      });

      if (inactiveMsg && window.location.pathname !== "/account-suspended") {
        router.replace("/account-suspended");
      }
    }
  }, [betterAuthSessionId, router]);

  useEffect(() => {
    if (isPending || !hasBetterAuthUser) {
      return;
    }

    let cancelled = false;

    const verify = async () => {
      try {
        const result = await apiFetch<{ user: AuthUser; session: AuthSessionMeta }>(
          "/api/v1/auth/session",
        );
        if (!cancelled) {
          setVerifiedState({
            sessionId: result.session.id,
            user: result.user,
            session: result.session,
            inactiveMessage: null,
          });
        }
      } catch (error) {
        if (cancelled) return;
        const inactiveMsg =
          error instanceof ApiClientError && error.code === "ACCOUNT_INACTIVE"
            ? error.message
            : null;

        setVerifiedState({
          sessionId: betterAuthSessionId ?? "none",
          user: null,
          session: null,
          inactiveMessage: inactiveMsg,
        });

        if (inactiveMsg && window.location.pathname !== "/account-suspended") {
          router.replace("/account-suspended");
        }
      }
    };

    void verify();

    return () => {
      cancelled = true;
    };
  }, [betterAuthSessionId, hasBetterAuthUser, isPending, router]);

  const isVerifyingCurrent =
    hasBetterAuthUser && verifiedState?.sessionId !== betterAuthSessionId;

  const activeUser = hasBetterAuthUser ? (verifiedState?.user ?? null) : null;
  const activeSession = hasBetterAuthUser ? (verifiedState?.session ?? null) : null;
  const inactiveMessage = verifiedState?.inactiveMessage ?? null;

  return (
    <AuthContext
      value={{
        user: activeUser,
        session: activeSession,
        isLoading: isPending || isVerifyingCurrent,
        isAuthenticated: Boolean(activeUser),
        inactiveMessage,
        refresh,
      }}
    >
      {children}
    </AuthContext>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return context;
}
