// Sentry for the edge runtime (nothing runs there today), loaded by src/instrumentation.ts. Off unless SENTRY_DSN is set.
import * as Sentry from '@sentry/nextjs'
import { sentryOptions } from './lib/sentryOptions'

const dsn = process.env.SENTRY_DSN
if (dsn) Sentry.init(sentryOptions(dsn))
