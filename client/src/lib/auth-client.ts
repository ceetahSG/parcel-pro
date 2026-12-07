import { createAuthClient } from "better-auth/react";
import { inferAdditionalFields } from "better-auth/client/plugins";

const stripTrailingSlash = (value: string): string => value.replace(/\/+$/, "");

const resolveAuthBaseUrl = (): string => {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (configured) {
    return stripTrailingSlash(configured);
  }
  if (typeof window !== "undefined") {
    return window.location.origin;
  }
  return stripTrailingSlash(
    process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000",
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
