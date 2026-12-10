import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type {
  AuthConfig,
  AuthSessionMeta,
  AuthUser,
  UserRole,
} from "./auth-types";
import { roleHomePath } from "./auth-types";

export type ServerSessionState =
  | {
      status: "authenticated";
      user: AuthUser;
      session: AuthSessionMeta;
    }
  | {
      status: "inactive";
      message: string;
    }
  | {
      status: "unauthenticated";
    };

const getBackendOrigin = (): string => {
  if (process.env.NODE_ENV !== "production") {
    const devOrigin =
      process.env.API_PROXY_TARGET?.trim() ||
      process.env.NEXT_PUBLIC_API_BASE_URL?.trim() ||
      process.env.NEXT_PUBLIC_APP_URL?.trim();
    if (devOrigin) {
      return devOrigin.replace(/\/+$/, "");
    }
    // Development fallback: the Next.js dev server proxies /api/* (next.config.ts).
    return "http://localhost:8080";
  }

  // Production (split-origin deployment): the API origin must be explicit —
  // never fall back to localhost or to the web app's own origin.
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  throw new Error(
    "NEXT_PUBLIC_API_BASE_URL must be set in production (split-origin deployment). See client/.env.example.",
  );
};

/**
 * Verifies the session and fresh user accountStatus directly against the
 * Express API (`GET /api/v1/auth/session`). Never relies on unverified cookies.
 */
export async function getServerSessionState(): Promise<ServerSessionState> {
  const requestHeaders = await headers();
  const cookieHeader = requestHeaders.get("cookie");

  if (!cookieHeader) {
    return { status: "unauthenticated" };
  }

  try {
    const response = await fetch(`${getBackendOrigin()}/api/v1/auth/session`, {
      method: "GET",
      headers: {
        cookie: cookieHeader,
      },
      cache: "no-store",
    });

    const payload = (await response.json().catch(() => null)) as
      | {
          success: true;
          data: { user: AuthUser; session: AuthSessionMeta };
        }
      | {
          success: false;
          error?: { code?: string; message?: string };
        }
      | null;

    if (response.ok && payload && payload.success) {
      return {
        status: "authenticated",
        user: payload.data.user,
        session: payload.data.session,
      };
    }

    if (
      response.status === 403 &&
      payload &&
      !payload.success &&
      payload.error?.code === "ACCOUNT_INACTIVE"
    ) {
      return {
        status: "inactive",
        message:
          payload.error.message ??
          "Your account has been suspended or deactivated.",
      };
    }

    return { status: "unauthenticated" };
  } catch {
    return { status: "unauthenticated" };
  }
}

export async function getPublicAuthConfig(): Promise<AuthConfig> {
  try {
    const response = await fetch(`${getBackendOrigin()}/api/v1/auth/config`, {
      method: "GET",
      cache: "no-store",
    });

    if (!response.ok) {
      return { googleEnabled: false };
    }

    const payload = (await response.json().catch(() => null)) as {
      success?: boolean;
      data?: AuthConfig;
    } | null;

    if (payload?.success && payload.data) {
      return {
        googleEnabled: Boolean(payload.data.googleEnabled),
      };
    }
    return { googleEnabled: false };
  } catch {
    return { googleEnabled: false };
  }
}

/**
 * Server-side route guard for protected layouts and pages.
 * Note: Express remains the authoritative enforcement boundary for all data.
 */
export async function requireServerAuth(
  allowedRoles?: UserRole[],
): Promise<{ user: AuthUser; session: AuthSessionMeta }> {
  const state = await getServerSessionState();

  if (state.status === "inactive") {
    redirect("/account-suspended");
  }

  if (state.status === "unauthenticated") {
    redirect("/login");
  }

  if (allowedRoles && !allowedRoles.includes(state.user.role)) {
    redirect(roleHomePath(state.user.role));
  }

  return { user: state.user, session: state.session };
}
