'use server'
// Workflow settings: who does each review step (QA1, QA2, Final QA) and the checklists those steps use. Super admins
// only: every action checks that first and logs what it changed (src/lib/audit.ts). Changing the steps themselves (adding,
// removing, reordering) makes a new version in the workflow builder (stage 5 of docs/SEO-SOP-SPEC.md), not here.
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { and, inArray, isNotNull, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { qaChecklists, users, workflowSteps, type StepOwner } from '@/db/schema'
import { requireSuperAdmin } from '@/lib/perm'
import { loadFlows, liveFlows } from '@/lib/flow'
import { withFlash } from '@/lib/flash'
import { audit } from '@/lib/audit'
import { KIND_LABEL } from '@/lib/format'

// saving happens on the Settings view; the Map (the page's first view) reads the same settings, so both are refreshed
const PAGE = '/agency/workflows', BACK = `${PAGE}?view=settings`
const done = (msg: string): never => { revalidatePath(PAGE); redirect(withFlash(BACK, 'ok', msg)) }
const fail = (msg: string): never => redirect(withFlash(BACK, 'err', msg))
const MAX_ITEMS = 40, MAX_ITEM = 300

// who does one review step: anyone with QA sign-off except the writer, or named team members. "everywhere" = the same
// step (same key) on every live workflow, so QA2 can be set once for Content creation, Content refresh and GBP posts.
export async function saveStepOwner(stepId: string, fd: FormData) {
  const me = await requireSuperAdmin()
  if (!z.uuid().safeParse(stepId).success) fail('That step was not found.')
  const live = liveFlows(await loadFlows(db))
  const flow = live.find((f) => f.steps.some((s) => s.id === stepId)), step = flow?.steps.find((s) => s.id === stepId)
  if (!flow || !step || step.stepType !== 'review') fail('That step was not found on a live workflow.')
  let owner: StepOwner = { rule: 'signoff_not_author' }, names = 'Anyone with QA sign-off except the writer'
  if (fd.get('rule') === 'users') {
    const picked = [...new Set(fd.getAll('user').map(String))].slice(0, 50)
    const team = picked.length ? await db.select({ id: users.id, name: users.name, username: users.username }).from(users)
      .where(and(inArray(users.id, picked), isNotNull(users.agencyRole), isNull(users.deactivatedAt))) : []
    if (!team.length) fail(`Pick at least one person for ${step!.label}, or let anyone with QA sign-off do it.`)
    owner = { rule: 'users', users: team.map((u) => u.id) }
    names = team.map((u) => u.name || u.username).join(', ')
  }
  const steps = fd.get('everywhere') === 'on' ? live.flatMap((f) => f.steps.filter((s) => s.key === step!.key && s.stepType === 'review')) : [step!]
  await db.update(workflowSteps).set({ owner }).where(inArray(workflowSteps.id, steps.map((s) => s.id)))
  const where = steps.length > 1 ? 'every workflow' : flow!.name
  await audit(me, 'workflow.owner', null, { step: step!.label, workflow: where, owners: names })
  done(`${step!.label} on ${where}: ${names}`)
}

// one type's checklist for one review step, one item per line (shared by every workflow that has the step)
export async function saveChecklist(kind: string, stage: string, fd: FormData) {
  const me = await requireSuperAdmin()
  const live = liveFlows(await loadFlows(db))
  const kinds = new Set(live.flatMap((f) => f.kinds)), step = live.flatMap((f) => f.steps).find((s) => s.key === stage && s.stepType === 'review' && s.checklist)
  if (!kinds.has(kind) || !step) fail('That checklist was not found.')
  const items = String(fd.get('items') ?? '').split(/\r?\n/).map((l) => l.trim().replace(/^([-*•]|\d+[.)])\s+/, '')).filter(Boolean)
  if (items.length > MAX_ITEMS) fail(`Keep a checklist to ${MAX_ITEMS} items or fewer.`)
  if (items.some((x) => x.length > MAX_ITEM)) fail(`Keep each item under ${MAX_ITEM} characters.`)
  await db.insert(qaChecklists).values({ kind, stage, items }).onConflictDoUpdate({ target: [qaChecklists.kind, qaChecklists.stage], set: { items } })
  const type = KIND_LABEL[kind] ?? kind
  await audit(me, 'workflow.checklist', null, { step: step!.label, type, items: items.length })
  done(items.length ? `${type} ${step!.label} checklist saved (${items.length} ${items.length === 1 ? 'item' : 'items'})` : `${type} ${step!.label} checklist cleared`)
}
