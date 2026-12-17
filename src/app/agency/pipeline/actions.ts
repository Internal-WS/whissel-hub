'use server'
// The sales pipeline. Every action needs Sales pipeline: Edit; archiving or deleting also needs All clients: Edit.
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { pipelineDeals, clients } from '@/db/schema'
import { requireAccess, can } from '@/lib/perm'
import { cleanUrl, today, LOST_REASONS } from '@/lib/format'

const done = (path: string, msg: string): never => { revalidatePath('/agency', 'layout'); redirect(`${path}?ok=${encodeURIComponent(msg)}`) }
const fail = (path: string, msg: string): never => redirect(`${path}?err=${encodeURIComponent(msg)}`)

const Deal = z.object({
  name: z.string().trim().min(1, 'Give the client a name.').max(120),
  website: z.string().trim().max(300).optional(),
  contactName: z.string().trim().max(120).optional(),
  contactEmail: z.union([z.literal(''), z.email()]).optional(),
  tier: z.enum(['', 'low', 'mid', 'high']).optional(),
  ownerId: z.string().optional(),
  stage: z.enum(['prospect', 'pitched', 'onboarding', 'active']).optional(),
  pitchedOn: z.string().optional(), signedOn: z.string().optional(), onboardedOn: z.string().optional(),
  notes: z.string().trim().max(5000).optional(),
})

export async function saveDeal(id: string | null, fd: FormData) {
  await requireAccess('pipeline')
  const back = id ? `/agency/pipeline/${id}` : '/agency/pipeline/new'
  const p = Deal.safeParse(Object.fromEntries(fd))
  if (!p.success) fail(back, p.error.issues[0].message)
  const v = p.data!
  const date = (x?: string) => (x && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null)
  const row = {
    name: v.name, website: v.website ? cleanUrl(v.website) : null, contactName: v.contactName || null, contactEmail: v.contactEmail || null,
    tier: (v.tier || null) as 'low' | 'mid' | 'high' | null, ownerId: v.ownerId || null, notes: v.notes || null,
    services: fd.getAll('services').map(String).filter((s) => s === 'seo' || s === 'marketing'), updatedAt: new Date(),
  }
  if (id) {
    const dates = Object.fromEntries((['pitchedOn', 'signedOn', 'onboardedOn'] as const).filter((k) => fd.has(k)).map((k) => [k, date(v[k])]))
    await db.update(pipelineDeals).set({ ...row, ...dates }).where(eq(pipelineDeals.id, id))
    done(back, 'Saved')
  }
  const stage = v.stage ?? 'prospect', t = today()
  const [created] = await db.insert(pipelineDeals).values({ ...row, stage, pitchedOn: stage === 'pitched' ? t : null, signedOn: ['onboarding', 'active'].includes(stage) ? t : null, onboardedOn: stage === 'active' ? t : null }).returning({ id: pipelineDeals.id })
  done(`/agency/pipeline/${created.id}`, 'Added to the pipeline')
}

export async function moveDeal(id: string, fd: FormData) {
  await requireAccess('pipeline')
  const stage = z.enum(['prospect', 'pitched', 'onboarding', 'active']).safeParse(fd.get('stage'))
  if (!stage.success) fail(`/agency/pipeline/${id}`, 'Pick a stage.')
  const cur = await db.query.pipelineDeals.findFirst({ where: eq(pipelineDeals.id, id) })
  if (!cur) fail('/agency/pipeline', 'That pipeline entry wasn’t found.')
  const t = today(), s = stage.data!
  await db.update(pipelineDeals).set({
    stage: s, lostOn: null, lostReason: null, updatedAt: new Date(),
    ...(s === 'pitched' && !cur!.pitchedOn ? { pitchedOn: t } : {}),
    ...(s === 'onboarding' && !cur!.signedOn ? { signedOn: t } : {}),
    ...(s === 'active' && !cur!.onboardedOn ? { onboardedOn: t } : {}),
  }).where(eq(pipelineDeals.id, id))
  done(`/agency/pipeline/${id}`, `Moved to ${s[0].toUpperCase() + s.slice(1)}`)
}

export async function loseDeal(id: string, fd: FormData) {
  const me = await requireAccess('pipeline')
  const reason = String(fd.get('reason') || '')
  if (!LOST_REASONS.includes(reason)) fail(`/agency/pipeline/${id}`, 'Pick a reason.')
  if (fd.get('archive') === 'on' && !can(me, 'clients', 'edit')) fail(`/agency/pipeline/${id}`, 'Archiving a client needs All clients: Edit.')
  const note = String(fd.get('note') || '').trim().slice(0, 500), lostOn = String(fd.get('lostOn') || '')
  const [d] = await db.update(pipelineDeals).set({ stage: 'lost', lostReason: note ? `${reason} (${note})` : reason, lostOn: /^\d{4}-\d{2}-\d{2}$/.test(lostOn) ? lostOn : today(), updatedAt: new Date() })
    .where(eq(pipelineDeals.id, id)).returning({ clientId: pipelineDeals.clientId })
  const archive = fd.get('archive') === 'on' && d?.clientId
  if (archive) {
    await db.update(clients).set({ active: false }).where(eq(clients.id, d.clientId!))
  }
  done(`/agency/pipeline/${id}`, archive ? 'Marked lost and archived in the hub' : 'Marked lost')
}

export async function linkDealClient(id: string, fd: FormData) {
  await requireAccess('pipeline')
  const clientId = String(fd.get('clientId') || '')
  if (!z.uuid().safeParse(clientId).success) fail(`/agency/pipeline/${id}`, 'Pick a client.')
  const taken = await db.query.pipelineDeals.findFirst({ where: eq(pipelineDeals.clientId, clientId) })
  if (taken && taken.id !== id) fail(`/agency/pipeline/${id}`, 'That client is already linked to another pipeline entry.')
  await db.update(pipelineDeals).set({ clientId, updatedAt: new Date() }).where(eq(pipelineDeals.id, id))
  done(`/agency/pipeline/${id}`, 'Linked')
}

export async function deleteDeal(id: string) {
  const me = await requireAccess('pipeline')
  if (!can(me, 'clients', 'edit')) fail(`/agency/pipeline/${id}`, 'Deleting a deal needs All clients: Edit.')
  await db.delete(pipelineDeals).where(eq(pipelineDeals.id, id))
  done('/agency/pipeline', 'Deleted from the pipeline')
}
