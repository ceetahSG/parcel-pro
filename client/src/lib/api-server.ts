import "server-only";
import { headers } from "next/headers";
import {
  ApiClientError,
  type ApiErrorDetail,
  type ApiSuccessEnvelope,
} from "./api-client";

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

export interface ServerApiResponse<T> {
  data: T;
  meta?: Record<string, unknown>;
}

/**
 * Calls the Express API from a Server Component, forwarding the caller's
 * session cookies so Express performs the real authentication/RBAC check.
 * Never treats a successful response as authorised data on its own — the
 * API is the enforcement boundary (docs/system-architecture.md §1.1).
 */
export async function serverApiRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<ServerApiResponse<T>> {
  const requestHeaders = await headers();
  const cookie = requestHeaders.get("cookie");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  const outgoingHeaders = new Headers(init.headers);
  if (cookie) {
    outgoingHeaders.set("cookie", cookie);
  }
  if (init.body && !outgoingHeaders.has("Content-Type")) {
    outgoingHeaders.set("Content-Type", "application/json");
  }

  const response = await fetch(`${getBackendOrigin()}${normalizedPath}`, {
    ...init,
    headers: outgoingHeaders,
    cache: "no-store",
  });

  const payload = (await response.json().catch(() => null)) as
    | ApiSuccessEnvelope<T>
    | {
        success: false;
        error?: { code?: string; message?: string; details?: ApiErrorDetail[] };
        requestId?: string;
      }
    | null;

  if (!response.ok || !payload || !payload.success) {
    const errorPayload = payload && !payload.success ? payload.error : null;
    throw new ApiClientError(
      response.status,
      errorPayload?.code ?? "REQUEST_FAILED",
      errorPayload?.message ?? "Request failed.",
      errorPayload?.details,
      payload?.requestId,
    );
  }

  return { data: payload.data, meta: payload.meta };
}
