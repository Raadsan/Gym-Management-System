import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dev is opened via both localhost and 127.0.0.1; allow HMR for both.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  async rewrites() {
    // Prefer 127.0.0.1 on Windows to avoid flaky ::1 (IPv6) ECONNREFUSED during proxying.
    const apiOrigin = process.env.API_PROXY_URL || "http://127.0.0.1:8008";
    // Optional: Windows gym PC with COM SDK (production enroll from VPS UI).
    // Example: ENROLL_PROXY_URL=http://100.x.x.x:8008  (Tailscale) or Cloudflare Tunnel URL.
    const enrollOrigin = (
      process.env.ENROLL_PROXY_URL ||
      process.env.BIOMETRIC_COM_PROXY_URL ||
      ""
    ).replace(/\/$/, "");

    const enrollRewrites = enrollOrigin
      ? [
          {
            source: "/api/biometric/enrollment",
            destination: `${enrollOrigin}/api/biometric/enrollment`,
          },
          {
            source: "/api/biometric/enrollment/:path*",
            destination: `${enrollOrigin}/api/biometric/enrollment/:path*`,
          },
          {
            source: "/api/biometric/staff-enrollment",
            destination: `${enrollOrigin}/api/biometric/staff-enrollment`,
          },
          {
            source: "/api/biometric/staff-enrollment/:path*",
            destination: `${enrollOrigin}/api/biometric/staff-enrollment/:path*`,
          },
          {
            source: "/api/biometric/trainer-enrollment",
            destination: `${enrollOrigin}/api/biometric/trainer-enrollment`,
          },
          {
            source: "/api/biometric/trainer-enrollment/:path*",
            destination: `${enrollOrigin}/api/biometric/trainer-enrollment/:path*`,
          },
        ]
      : [];

    return [
      ...enrollRewrites,
      // /api/auth/* is handled by app/api/auth/[...all] (takes priority over rewrites).
      // Everything else under /api goes to the main API (VPS ADMS / business logic).
      {
        source: "/api/:path*",
        destination: `${apiOrigin}/api/:path*`,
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
