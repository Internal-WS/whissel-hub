// Sentry in the browser (what's sent: src/lib/sentryOptions.ts). Off unless NEXT_PUBLIC_SENTRY_DSN was set when the
// hub was built: Next.js writes it into the browser code at `pnpm build`.
import * as Sentry from '@sentry/nextjs'
import { sentryOptions } from './lib/sentryOptions'

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN
if (dsn) Sentry.init(sentryOptions(dsn))

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart
