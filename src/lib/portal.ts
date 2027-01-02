// What a client login may see. Every portal page and action goes through here.
import 'server-only'
import { cache } from 'react'
import { notFound, redirect } from 'next/navigation'
import { and, asc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { clients, onboardingSteps, pipelineDeals } from '@/db/schema'
import { requireClientAccess, can, homeFor } from './perm'
import { withFlash } from './flash'
import { typesFor } from './seo'
import { hiddenIds, notHidden } from './hidden'

// clients only ever see work that has passed internal QA
export const VISIBLE = ['client_review', 'changes_requested', 'approved', 'scheduled', 'published', 'optimized']
export const CLIENT_LABEL: Record<string, string> = { client_review: 'Waiting for you', changes_requested: 'We’re revising', approved: 'Approved', scheduled: 'Scheduled', published: 'Live', optimized: 'Live' }

export const portalContext = cache(async (slug: string) => {
  const { me, client } = await requireClientAccess(slug)
  // the team previews the portal with All clients: View (Page access)
  if (me.agencyRole && !can(me, 'clients')) redirect(withFlash(homeFor(me), 'err', 'You don’t have access to that page. A super admin can change that.'))
  const [deal, steps, accounts] = await Promise.all([
    db.query.pipelineDeals.findFirst({ where: eq(pipelineDeals.clientId, client.id) }),
    db.select().from(onboardingSteps).where(eq(onboardingSteps.clientId, client.id)).orderBy(asc(onboardingSteps.sort), asc(onboardingSteps.createdAt)),
    me.agencyRole ? db.select({ slug: clients.slug, name: clients.name }).from(clients).where(and(eq(clients.active, true), notHidden(clients.id, await hiddenIds()))).orderBy(clients.name) : Promise.resolve(me.memberships.map((m) => ({ slug: m.slug, name: m.name }))),
  ])
  const onboarding = deal?.stage === 'onboarding' ? steps : []
  // while the client is onboarding, the onboarding page is all they see until every step (theirs and ours) is done
  const locked = deal?.stage === 'onboarding' && (!steps.length || steps.some((s) => !s.doneAt))
  const seo = typesFor(client, 'seo').length > 0, mkt = typesFor(client, 'marketing').length > 0
  return {
    me, client, onboarding, locked, accounts, seo,
    marketing: mkt || client.reportInPortal || client.leadsInPortal,
    // the team records the client's answer with Client approvals: Edit (the item page checks marketing work by item)
    canApprove: me.agencyRole ? can(me, 'approvals', 'edit') : me.memberships.some((m) => m.clientId === client.id && m.role === 'approver'),
    team: !!me.agencyRole,
  }
})

// a portal page; some only exist when a setting is on (e.g. the report). While onboarding is locked the layout shows
// the onboarding page instead, so pages render nothing
export async function portalPage(slug: string, allowed: (c: Awaited<ReturnType<typeof portalContext>>) => boolean = () => true) {
  const ctx = await portalContext(slug)
  if (!ctx.locked && !allowed(ctx)) notFound()
  return ctx
}
