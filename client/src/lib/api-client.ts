export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorEnvelope {
  success: false;
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
  };
  requestId?: string;
}

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  meta?: Record<string, unknown>;
  requestId?: string;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorDetail[];
  readonly requestId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: ApiErrorDetail[],
    requestId?: string,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

const getApiBaseUrl = (): string => {
  // Same-origin architecture (Stage 17C): the browser always calls this
  // app's public origin; next.config.ts rewrites /api/* to the backend.
  // No deployment URL is ever baked into the client bundle.
  return "";
};

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { data } = await apiFetchWithMeta<T>(path, init);
  return data;
}

/**
 * Same as `apiFetch` but keeps the envelope's `meta` block (pagination) and
 * `requestId`. Added for the paginated parcel list; existing callers keep
 * using `apiFetch`.
 */
export async function apiFetchWithMeta<T>(
  path: string,
  init: RequestInit = {},
): Promise<{ data: T; meta?: Record<string, unknown>; requestId?: string }> {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${getApiBaseUrl()}${normalizedPath}`;

  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(url, {
    ...init,
    headers,
    credentials: "include",
  });

  const payload = (await response.json().catch(() => null)) as
    | ApiSuccessEnvelope<T>
    | ApiErrorEnvelope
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

  return { data: payload.data, meta: payload.meta, requestId: payload.requestId };
}
