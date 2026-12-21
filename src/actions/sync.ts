'use server'
// "Sync now" on a client's Analytics tab: super admins only. Pulls Search Console, GA4 and Business Profile for that
// client in the background (never DataForSEO). Logged in audit_log.
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { clients } from '@/db/schema'
import { requireSuperAdmin } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { audit } from '@/lib/audit'
import { startSync } from '@/lib/syncRuns'

export async function syncAnalytics(slug: string) {
  const me = await requireSuperAdmin()
  const back = `/seo/clients/${encodeURIComponent(slug)}/analytics`
  const c = await db.query.clients.findFirst({ where: and(eq(clients.slug, slug), eq(clients.active, true)), columns: { slug: true, gscSite: true, ga4Property: true, gbpLocations: true } })
  if (!c) redirect(withFlash('/seo', 'err', 'That client isn’t active.'))
  if (!c.gscSite && !c.ga4Property && !c.gbpLocations.length) redirect(withFlash(back, 'err', 'Nothing to sync: connect Search Console, GA4 or Business Profile first.'))
  if (!startSync(c.slug)) redirect(withFlash(back, 'err', 'A sync is already running for this client.'))
  await audit(me, 'analytics.sync', null, { client: c.slug })
  revalidatePath(back)
  redirect(withFlash(back, 'ok', 'Sync started: Search Console, GA4 and Business Profile. Refresh in a minute or two.'))
}
