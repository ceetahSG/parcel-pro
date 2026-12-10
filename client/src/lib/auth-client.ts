import { createAuthClient } from "better-auth/react";
import { inferAdditionalFields } from "better-auth/client/plugins";

// Same-origin architecture (Stage 17C): no `baseURL` is passed on purpose —
// the installed Better Auth version resolves the browser's current origin
// (window.location.origin), so authentication always goes to this app's
// public origin and is rewritten to the backend by next.config.ts. Preview
// deployments on their own *.vercel.app host therefore work without any
// baked URL (docs/vercel-deployment-setup.md).
export const authClient = createAuthClient({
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
