import 'server-only'
import { spawn } from 'node:child_process'
import path from 'node:path'

// "Sync now" on a client's Analytics tab (super admins): runs the nightly pull for that one client in the background,
// Search Console, GA4 and Business Profile only. It never calls DataForSEO (that's the separate jobs:ai pull, which
// costs money). One run per client at a time; the run saves its own errors on the client like the nightly pull.
const running = new Map<string, number>()

export const isSyncing = (slug: string) => running.has(slug)

export function startSync(slug: string) {
  if (running.has(slug)) return false
  const root = process.cwd()
  const child = spawn(path.join(root, 'node_modules/.bin/tsx'), ['src/jobs/nightly.ts', `--client=${slug}`, '--only=gsc,ga4,gbp'], { cwd: root, stdio: 'ignore', env: process.env })
  running.set(slug, Date.now())
  const done = () => running.delete(slug)
  child.on('exit', done)
  child.on('error', done)
  return true
}
