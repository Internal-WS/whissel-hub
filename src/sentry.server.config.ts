// Sentry for the Node.js server, loaded by src/instrumentation.ts. Off unless SENTRY_DSN is set.
import * as Sentry from '@sentry/nextjs'
import { sentryOptions } from './lib/sentryOptions'

const dsn = process.env.SENTRY_DSN
if (dsn) {
  Sentry.init({
    ...sentryOptions(dsn),
    // never attach request bodies (sign-in and password forms post through here); the filter drops them too
    integrations: [Sentry.httpIntegration({ maxRequestBodySize: 'none' })],
  })
}
