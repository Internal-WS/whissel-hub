import { withSentryConfig } from '@sentry/nextjs/config'
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // photo uploads go one file per request (25 MB each, see src/lib/library.ts)
  experimental: { serverActions: { bodySizeLimit: '26mb' } },
  serverExternalPackages: ['sharp'],
  // the sign-in page and the connector's Allow page (src/app/oauth) can't be shown inside another site's frame,
  // so nobody can trick a click on Allow
  async headers() {
    const noFrames = [{ key: 'X-Frame-Options', value: 'DENY' }, { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" }]
    return [{ source: '/oauth/:path*', headers: noFrames }, { source: '/login', headers: noFrames }]
  },
};

// Sentry (src/instrumentation.ts): errors are only sent when SENTRY_DSN is set. Source maps, for readable stack traces,
// are uploaded during `pnpm build` only when SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT are set.
const uploadSourceMaps = !!(process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT)

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  telemetry: false,
  widenClientFileUpload: true,
  sourcemaps: { disable: !uploadSourceMaps, deleteSourcemapsAfterUpload: true },
});
