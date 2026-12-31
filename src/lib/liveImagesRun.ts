// Agency Hub → "Photos from live pages": runs src/lib/liveImages.ts fillFromLive inside the hub, in the background, one
// run at a time, and keeps its progress for the page to follow (like the Google Drive import). A redeploy or restart
// stops a run; starting again carries on, because the ones already done have photos and are skipped.
import 'server-only'
import * as Sentry from '@sentry/nextjs'
import { db } from '@/db'
import { fillFromLive, type FillProgress } from '@/lib/liveImages'

export type LiveRun = FillProgress & { scope: string; write: boolean; startedAt: number; finishedAt: number | null; error: string | null; by: string }
const box = globalThis as unknown as { liveImagesRun?: LiveRun | null }
export const liveRun = () => box.liveImagesRun ?? null

export function startLiveRun(o: { clientId: string | null; scope: string; kinds: string[]; write: boolean; by: string; byName: string }) {
  const now = box.liveImagesRun
  if (now && !now.finishedAt) return false
  const r: LiveRun = { phase: 'reading', total: 0, read: 0, unread: 0, saved: 0, attached: 0, photoErrors: 0, clients: [], scope: o.scope, write: o.write, startedAt: Date.now(), finishedAt: null, error: null, by: o.byName }
  box.liveImagesRun = r
  void fillFromLive(db, { clientId: o.clientId, kinds: o.kinds, write: o.write, by: o.by }, (p) => Object.assign(r, p, { clients: [...p.clients] }))
    .catch((e) => { console.error('[live images] the run failed', e); Sentry.captureException(e); r.error = 'It stopped with an error. Start it again to carry on.' })
    .finally(() => { r.finishedAt = Date.now() })
  return true
}
