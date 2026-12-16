import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dev is opened via both localhost and 127.0.0.1; allow HMR for both.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  async rewrites() {
    // Prefer 127.0.0.1 on Windows to avoid flaky ::1 (IPv6) ECONNREFUSED during proxying.
    const apiOrigin = process.env.API_PROXY_URL || "http://127.0.0.1:5000";
    return [
      {
        source: "/api/auth/:path*",
        destination: `${apiOrigin}/api/auth/:path*`,
      },
      {
        source: "/api/biometric/:path*",
        destination: `${apiOrigin}/api/biometric/:path*`,
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/dashboard/members",
        destination: "/dashboard/membership",
        permanent: false,
      },
      {
        source: "/dashboard/memberships",
        destination: "/dashboard/membership",
        permanent: false,
      },
      {
        source: "/dashboard/membership-renewals",
        destination: "/dashboard/membership",
        permanent: false,
      },
    ];
  },
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
