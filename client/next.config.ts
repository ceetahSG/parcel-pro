import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    // Same-origin architecture (Stage 17C): the browser only ever talks to
    // this app's public origin. Every /api/* request — Better Auth
    // (/api/auth/*) including OAuth callbacks, and the REST API (/api/v1/*
    // including webhooks) — is forwarded verbatim (method, path, query,
    // body, Set-Cookie) to the Express backend. The client has no Next.js
    // route handlers under /api, so this rule cannot conflict with app
    // routes, and page paths never match it. The backend keeps its own
    // origin for direct health checks and SSLCommerz gateway callbacks.
    //
    // Production: API_BASE_URL is the backend deployment URL, read at build
    // time (rewrites are collected into the routes manifest) — fail closed
    // rather than shipping a build with no proxy target.
    // Development: the local Express server (unchanged from Stage 17B).
    const target =
      process.env.NODE_ENV === "production"
        ? process.env.API_BASE_URL?.trim()
        : process.env.API_PROXY_TARGET?.trim() || "http://localhost:8080";

    if (!target) {
      throw new Error(
        "API_BASE_URL must be set for production builds: it is the backend deployment URL that /api/* is rewritten to. See client/.env.example.",
      );
    }

    return [
      {
        source: "/api/:path*",
        destination: `${target.replace(/\/+$/, "")}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
