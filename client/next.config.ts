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
    // In production the reverse proxy serves /api/* from the Express API.
    // In development, proxy through Next.js so the browser sees one origin
    // and Better Auth cookies stay first-party.
    if (process.env.NODE_ENV === "production") {
      return [];
    }

    const proxyTarget = process.env.API_PROXY_TARGET ?? "http://localhost:8080";

    return [
      {
        source: "/api/:path*",
        destination: `${proxyTarget}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
