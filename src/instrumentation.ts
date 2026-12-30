// Starts Sentry on the server when SENTRY_DSN is set (what's sent: src/lib/sentryOptions.ts), and the Claude API writer
// when AI_WRITER=on (src/lib/aiWriter.ts, docs/ai-writer.md): only on the server that should spend, never by default.
// With NIGHTLY=on it also runs the nightly data pull each night (src/lib/nightly.ts): on the server only, never on laptops.
import * as Sentry from '@sentry/nextjs'

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./sentry.server.config')
    if ((await import('./lib/writerEnv')).writerOn()) (await import('./lib/aiWriter')).startWriter()
    if (process.env.NIGHTLY === 'on') (await import('./lib/nightly')).startNightly()
  }
  if (process.env.NEXT_RUNTIME === 'edge') await import('./sentry.edge.config')
}

// errors in pages, server actions and route handlers
export const onRequestError = Sentry.captureRequestError
