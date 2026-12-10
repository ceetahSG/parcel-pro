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
    // Topology (Stage 17B, docs/vercel-deployment-setup.md): the Express API
    // runs as its own Vercel project on its own origin (www + api subdomains
    // of one parent domain). Browser and server-side fetches therefore call
    // the API origin directly via NEXT_PUBLIC_API_BASE_URL — production needs
    // no proxy here, so the production rewrite list is intentionally empty.
    //
    // Development keeps the single-origin proxy so the browser sees one
    // origin and Better Auth cookies stay first-party while iterating.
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
