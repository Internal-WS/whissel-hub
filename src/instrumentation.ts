// Starts Sentry on the server when SENTRY_DSN is set (what's sent: src/lib/sentryOptions.ts).
import * as Sentry from '@sentry/nextjs'

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await import('./sentry.server.config')
  if (process.env.NEXT_RUNTIME === 'edge') await import('./sentry.edge.config')
}

// errors in pages, server actions and route handlers
export const onRequestError = Sentry.captureRequestError
