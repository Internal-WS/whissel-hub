// Sentry for the nightly jobs. They run outside Next.js, so they start their own. Does nothing without SENTRY_DSN.
// Sends: a run that crashes, a failed sheets or docs sync, and one warning on nights when some clients' pulls failed
// (their errors are on each client's Connections page). Runs as the "nightly-pull" monitor, so Sentry also warns when a
// night's run fails or doesn't happen. What's in each report is filtered the same way as the hub (src/lib/sentryOptions.ts).
import * as Sentry from '@sentry/node'
import { sentryOptions } from '../lib/sentryOptions'

const dsn = process.env.SENTRY_DSN
if (dsn) Sentry.init(sentryOptions(dsn))

export const reportError = (e: unknown, job: string) => { if (dsn) Sentry.captureException(e, { tags: { job } }) }
export const reportWarning = (message: string, extra: Record<string, number>) => { if (dsn) Sentry.captureMessage(message, { level: 'warning', extra }) }

export function monitored<T>(run: () => Promise<T>): Promise<T> {
  if (!dsn) return run()
  return Sentry.withMonitor('nightly-pull', run, {
    schedule: { type: 'crontab', value: '30 4 * * *' }, // deploy/whissel-jobs.timer
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, // systemd runs the timer in the server's time zone
    checkinMargin: 30,
    maxRuntime: 90,
  })
}

// waits for reports to go out before the process ends
export const flushReports = async () => { if (dsn) await Sentry.flush(5000) }
