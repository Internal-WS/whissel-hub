'use server'
// The onboarding questionnaire: the client fills it in on their portal's onboarding page; the team reads it and can
// fill it in (Client onboarding: Edit) on the client's Questionnaire page. Questions: src/lib/questionnaire.ts.
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { clientQuestionnaires, clients, onboardingSteps } from '@/db/schema'
import { requireUser, requireClientAccess, can, type Me } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { MAX_LEN, ACCESS_CHOICES, fieldsOf, looksLikePassword, sectionByKey, type Answers } from '@/lib/questionnaire'

const go = (path: string, key: 'ok' | 'err', msg: string): never => { revalidatePath('/', 'layout'); redirect(withFlash(path, key, msg)) }

// who may change a client's answers: a login of that client, or the team with Client onboarding: Edit
async function allowed(clientId: string, from: FormDataEntryValue | null) {
  const me = await requireUser()
  const c = /^[0-9a-f-]{36}$/i.test(clientId) ? await db.query.clients.findFirst({ where: eq(clients.id, clientId), columns: { id: true, slug: true } }) : undefined
  if (!c) return go('/portal', 'err', 'That questionnaire isn’t available.')
  if (me.agencyRole) {
    await requireClientAccess(c.slug)
    if (!can(me, 'onboarding', 'edit')) return go(`/agency/clients/${c.slug}`, 'err', 'You need Client onboarding: Edit to change the questionnaire.')
  } else if (!me.memberships.some((m) => m.clientId === c.id)) return go('/portal', 'err', 'That questionnaire isn’t available.')
  // the team works on its own page unless it's previewing the portal
  const back = me.agencyRole && from !== 'portal' ? `/agency/clients/${c.slug}/questionnaire?edit=1` : `/portal/${c.slug}/onboarding`
  return { me, client: c, back }
}

const row = (clientId: string) => db.query.clientQuestionnaires.findFirst({ where: eq(clientQuestionnaires.clientId, clientId) })

// saves one section's answers (blank answers are removed)
export async function saveQuestionnaire(clientId: string, sectionKey: string, fd: FormData) {
  const { me, client, back } = await allowed(clientId, fd.get('from'))
  const section = sectionByKey.get(sectionKey)
  if (!section) return go(back, 'err', 'That part of the questionnaire doesn’t exist.')
  const current = (await row(client.id))?.answers ?? {}
  const next: Answers = { ...current }
  for (const f of fieldsOf(section)) {
    let v = String(fd.get(f.key) ?? '').replace(/\r\n?/g, '\n').trim()
    if (f.kind === 'access') v = ACCESS_CHOICES.some(([k]) => k === v) ? v : ''
    else v = v.slice(0, MAX_LEN[f.kind])
    if (looksLikePassword(v)) return go(`${back}${back.includes('?') ? '&' : '?'}q=${section.key}#q-${section.key}`, 'err', 'Please don’t send passwords here. Nothing in this part was saved.')
    if (v) next[f.key] = v; else delete next[f.key]
  }
  await db.insert(clientQuestionnaires).values({ clientId: client.id, answers: next, updatedAt: new Date(), updatedBy: me.id })
    .onConflictDoUpdate({ target: clientQuestionnaires.clientId, set: { answers: next, updatedAt: new Date(), updatedBy: me.id } })
  // ?q= names the part to open next (a redirect from a server action can lose the #section)
  const after = fd.get('next') ? String(fd.get('next')) : section.key, open = sectionByKey.has(after) ? after : section.key
  return go(`${back}${back.includes('?') ? '&' : '?'}q=${open}#q-${open}`, 'ok', `Saved: ${section.title}`)
}

// sends it to the team: marks the questionnaire step done (answers can still be changed afterwards)
export async function submitQuestionnaire(clientId: string, fd: FormData) {
  const { me, client, back } = await allowed(clientId, fd.get('from'))
  const now = new Date()
  await db.insert(clientQuestionnaires).values({ clientId: client.id, submittedAt: now, submittedBy: me.id, updatedAt: now, updatedBy: me.id })
    .onConflictDoUpdate({ target: clientQuestionnaires.clientId, set: { submittedAt: now, submittedBy: me.id } })
  await db.update(onboardingSteps).set({ doneAt: now, doneBy: me.id, answeredAt: now })
    .where(and(eq(onboardingSteps.clientId, client.id), eq(onboardingSteps.kind, 'questionnaire'), isNull(onboardingSteps.doneAt)))
  return go(back, 'ok', me.agencyRole ? 'Marked as sent' : 'Thank you! Your answers are with our team.')
}

// the team only: include the website questions (when we're building or redesigning the client's site)
export async function setQuestionnaireWebsite(clientId: string, fd: FormData) {
  const { me, client, back }: { me: Me; client: { id: string; slug: string }; back: string } = await allowed(clientId, 'team')
  if (!me.agencyRole) return go(back, 'err', 'Only our team changes that.')
  const website = fd.get('website') === 'on'
  await db.insert(clientQuestionnaires).values({ clientId: client.id, website, updatedAt: new Date(), updatedBy: me.id })
    .onConflictDoUpdate({ target: clientQuestionnaires.clientId, set: { website } })
  return go(back, 'ok', website ? 'Website questions added' : 'Website questions taken out')
}
