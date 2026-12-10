import { createAuthClient } from "better-auth/react";
import { inferAdditionalFields } from "better-auth/client/plugins";

const stripTrailingSlash = (value: string): string => value.replace(/\/+$/, "");

const resolveAuthBaseUrl = (): string => {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (configured) {
    return stripTrailingSlash(configured);
  }
  if (process.env.NODE_ENV !== "production") {
    // Development runs single-origin: the Next.js dev server proxies
    // /api/auth/* to the Express API, so the page origin is correct.
    if (typeof window !== "undefined") {
      return window.location.origin;
    }
    return stripTrailingSlash(
      process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000",
    );
  }
  // Production (split-origin deployment): Better Auth lives on the API
  // origin — never fall back to localhost or the web app's own origin.
  throw new Error(
    "NEXT_PUBLIC_API_BASE_URL must be set in production (split-origin deployment). See client/.env.example.",
  );
};

export const authClient = createAuthClient({
  baseURL: resolveAuthBaseUrl(),
  basePath: "/api/auth",
  fetchOptions: {
    credentials: "include",
  },
  plugins: [
    inferAdditionalFields({
      user: {
        role: { type: "string", required: false, input: false },
        phone: { type: "string", required: false, input: true },
        employeeId: { type: "string", required: false, input: false },
        branchId: { type: "string", required: false, input: false },
        accountStatus: { type: "string", required: false, input: false },
        lastLoginAt: { type: "date", required: false, input: false },
      },
    }),
  ],
});

export type AuthClientSession = typeof authClient.$Infer.Session;
