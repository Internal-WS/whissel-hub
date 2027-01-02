'use server'
// Clients, their settings, portal logins and onboarding steps. Each action checks page access first: All clients: Edit,
// Analytics: Edit (connections) or Client onboarding: Edit.
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { and, desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { clients, clientMembers, users, pipelineDeals, onboardingSteps, type ContentType } from '@/db/schema'
import { requireSuperAdmin } from '@/lib/perm'
import { KIND_LABEL, cleanUrl, isMkt, today } from '@/lib/format'
import { ONBOARD_TEMPLATE } from '@/lib/onboarding'
import { cleanEmail, cleanUsername, emailProblem, usernameFromEmail, usernameProblem, usernameTaken } from '@/lib/accounts'
import { audit } from '@/lib/audit'
import { isUploadedLogo, saveLogo } from '@/lib/logo'
import { ImageError } from '@/lib/library'
import { hashPassword } from '@/lib/password'
import { passwordProblem } from '@/lib/loginRules'

const done = (path: string, msg: string): never => { revalidatePath('/agency', 'layout'); redirect(`${path}?ok=${encodeURIComponent(msg)}`) }
const fail = (path: string, msg: string): never => redirect(`${path}?err=${encodeURIComponent(msg)}`)
const slugOf = async (id: string) => (await db.query.clients.findFirst({ where: eq(clients.id, id), columns: { slug: true } }))?.slug ?? ''
const base = (slug: string) => `/agency/clients/${slug}`

// deliverable types and targets from the settings form: kinds=blog&target_blog=4…
function readTypes(fd: FormData): ContentType[] {
  return fd.getAll('kinds').map(String).filter((k) => k in KIND_LABEL).map((kind) => {
    const t = Number(fd.get(`target_${kind}`)); return Number.isFinite(t) && t > 0 ? { kind, target: Math.min(500, Math.round(t)) } : { kind }
  })
}

export async function createClient(fd: FormData) {
  const me = await requireSuperAdmin()
  const name = String(fd.get('name') || '').trim(), slug = String(fd.get('slug') || '').trim().toLowerCase(), deal = String(fd.get('deal') || '')
  const back = `/agency/clients/new${deal ? `?deal=${deal}` : ''}`
  if (!name) fail(back, 'Give the client a name.')
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) fail(back, 'The web address name can only use lowercase letters, numbers and dashes.')
  if (await db.query.clients.findFirst({ where: eq(clients.slug, slug) })) fail(back, 'Another client already uses that web address name.')
  const types = readTypes(fd)
  const test = fd.get('test') === 'on'
  const [c] = await db.insert(clients).values({ name, slug, website: cleanUrl(String(fd.get('website') || '')), contentTypes: types, privateTo: test ? me.id : null }).returning()
  // a test client skips onboarding and the pipeline, so it's ready to use straight away
  if (test) { await audit(me, 'client.test', null, { client: slug, private: true }); done(base(slug), 'Test client added: only you can see it') }
  const services = [types.some((t) => !isMkt(t.kind)) && 'seo', types.some((t) => isMkt(t.kind)) && 'marketing'].filter(Boolean) as string[]
  if (deal && z.uuid().safeParse(deal).success) await db.update(pipelineDeals).set({ clientId: c.id, services, updatedAt: new Date() }).where(eq(pipelineDeals.id, deal))
  else await db.insert(pipelineDeals).values({ name, website: c.website, services, stage: 'onboarding', signedOn: today(), clientId: c.id })
  done(base(slug), 'Client added')
}

export async function saveAccount(id: string, fd: FormData) {
  const me = await requireSuperAdmin()
  const slug = await slugOf(id), name = String(fd.get('name') || '').trim(), logo = String(fd.get('logo') || '').trim()
  if (!name) fail(`${base(slug)}/settings`, 'Give the client a name.')
  if (logo && !/^https:\/\/\S+$/.test(logo)) fail(`${base(slug)}/settings`, 'The logo needs to be an https:// image address.')
  const was = await db.query.clients.findFirst({ where: eq(clients.id, id), columns: { state: true, privateTo: true, logoUrl: true } })
  if (!was) fail('/agency', 'That client wasn’t found.')
  const raw = String(fd.get('state') || 'active'), state = (['active', 'paused', 'lost'] as const).find((s) => s === raw) ?? 'active'
  const test = fd.get('test') === 'on', privateTo = test ? (was!.privateTo ?? me.id) : null
  await db.update(clients).set({
    // a blank address keeps an uploaded logo (the field only shows web addresses); Remove logo takes it off
    name, website: cleanUrl(String(fd.get('website') || '')), logoUrl: logo || (isUploadedLogo(was!.logoUrl) ? was!.logoUrl : null), active: state === 'active', state, privateTo,
    ...(state !== was!.state ? { stateChangedAt: new Date() } : {}),
  }).where(eq(clients.id, id))
  if (state !== was!.state) {
    await audit(me, 'client.state', null, { client: slug, from: was!.state, to: state })
    // the sales pipeline follows: lost there too, and back to active when they return
    if (state === 'lost') await db.update(pipelineDeals).set({ stage: 'lost', updatedAt: new Date() }).where(eq(pipelineDeals.clientId, id))
    else if (was!.state === 'lost') await db.update(pipelineDeals).set({ stage: 'active', updatedAt: new Date() }).where(and(eq(pipelineDeals.clientId, id), eq(pipelineDeals.stage, 'lost')))
  }
  if (!!was!.privateTo !== test) await audit(me, 'client.test', null, { client: slug, private: test })
  done(`${base(slug)}/settings`, state === 'active' ? 'Account saved' : `Client ${state}: off the main pages, and the AI stops writing for them`)
}

// a logo file from the person's computer, shrunk and stored by the hub (src/lib/logo.ts)
export async function uploadLogo(id: string, fd: FormData) {
  const me = await requireSuperAdmin()
  const slug = await slugOf(id), back = `${base(slug)}/settings`
  if (!slug) fail('/agency', 'That client wasn’t found.')
  const f = fd.get('logoFile')
  if (!(f instanceof File) || !f.size) fail(back, 'Choose a logo image first.')
  let url: string
  try { url = await saveLogo(db, id, Buffer.from(await (f as File).arrayBuffer()), { uploadedBy: me.id, originalName: (f as File).name.slice(0, 200) }) }
  catch (e) { if (e instanceof ImageError) fail(back, `Couldn’t use that logo: ${e.message}.`); throw e }
  await db.update(clients).set({ logoUrl: url! }).where(eq(clients.id, id))
  done(back, 'Logo uploaded')
}

export async function removeLogo(id: string) {
  await requireSuperAdmin()
  const slug = await slugOf(id)
  await db.update(clients).set({ logoUrl: null }).where(eq(clients.id, id))
  done(`${base(slug)}/settings`, 'Logo removed: their website’s icon shows instead')
}

export async function saveSettings(id: string, fd: FormData) {
  await requireSuperAdmin()
  const slug = await slugOf(id), digits = (k: string) => String(fd.get(k) || '').replace(/\D/g, '') || null
  const drive = String(fd.get('driveFolder') || '').trim().match(/(?:folders\/)?([A-Za-z0-9_-]{20,})/)?.[1] ?? null
  await db.update(clients).set({
    contentTypes: readTypes(fd), seoClientApproval: fd.get('seoApproval') === 'on', marketingClientApproval: fd.get('mktApproval') === 'on', reportInPortal: fd.get('report') === 'on',
    googleAdsCustomer: digits('googleAds'), metaAdAccount: digits('meta'), tiktokAdvertiserId: digits('tiktok'), driveFolderId: drive,
  }).where(eq(clients.id, id))
  done(`${base(slug)}/settings`, 'Settings saved')
}

export async function saveSources(id: string, fd: FormData) {
  await requireSuperAdmin()
  const slug = await slugOf(id), get = (k: string) => String(fd.get(k) || '').trim() || null
  const ga4 = get('ga4')
  if (ga4 && !/^\d{6,12}$/.test(ga4)) fail(`${base(slug)}/connections`, 'The GA4 property ID is a number, like 312345678.')
  // Business Profile: one location per line, as `pnpm gbp:locations` prints them (accounts/…/locations/…)
  const gbp = [...new Set(String(fd.get('gbp') || '').split(/[\s,]+/).map((s) => s.trim()).filter(Boolean))]
  if (gbp.some((l) => !/^accounts\/\d+\/locations\/\d+$/.test(l)) || gbp.length > 50) fail(`${base(slug)}/connections`, 'Business Profile locations look like accounts/123/locations/456, one per line.')
  await db.update(clients).set({ gscSite: get('gsc'), ga4Property: ga4, gbpLocations: gbp, analyticsError: null }).where(eq(clients.id, id))
  done(`${base(slug)}/connections`, 'Saved. Numbers arrive with the next nightly pull.')
}

// ── portal logins. A new email gets a client login with a username and a first password (they choose their own when
// they first sign in); an email that already has a login just gets access to this client.
export async function addMember(clientId: string, fd: FormData) {
  const me = await requireSuperAdmin()
  const slug = await slugOf(clientId), back = `${base(slug)}/access`
  const email = cleanEmail(fd.get('email')), role = fd.get('role') === 'viewer' ? 'viewer' : 'approver'
  const emailBad = emailProblem(email)
  if (emailBad) fail(back, emailBad)
  const [found] = await db.select({ id: users.id, username: users.username, name: users.name, agencyRole: users.agencyRole, deactivatedAt: users.deactivatedAt })
    .from(users).where(eq(sql`lower(${users.email})`, email)).limit(1)
  if (found?.agencyRole) fail(back, 'That person is on the Whissel team, so they already see everything.')
  if (found?.deactivatedAt) fail(back, 'That login is turned off. A super admin can turn it back on in Users.')
  let user = found
  if (!user) {
    const name = String(fd.get('name') || '').trim().slice(0, 120) || null, password = String(fd.get('password') ?? '')
    const username = cleanUsername(fd.get('username')) || await usernameFromEmail(email)
    const bad = usernameProblem(username) ?? (password ? passwordProblem(password, { username, email, name }) : 'Give them a first password (Make one makes a strong one).')
    if (bad) fail(back, bad)
    if (await usernameTaken(username)) fail(back, 'That username is taken. Pick another.')
    ;[user] = await db.insert(users).values({ email, name, username, passwordHash: await hashPassword(password), mustChangePassword: true, passwordChangedAt: new Date() })
      .returning({ id: users.id, username: users.username, name: users.name, agencyRole: users.agencyRole, deactivatedAt: users.deactivatedAt })
    await audit(me, 'user.create', user, { role: 'Client login', from: 'Portal access' })
  }
  await db.insert(clientMembers).values({ clientId, userId: user!.id, role }).onConflictDoUpdate({ target: [clientMembers.clientId, clientMembers.userId], set: { role } })
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId), columns: { name: true } })
  await audit(me, 'user.access_add', user!, { client: c?.name, access: role })
  done(back, found ? `${found.username} can now open this account` : `${user!.username} can sign in to the portal. Give them their password separately.`)
}
export async function setMemberRole(clientId: string, userId: string, fd: FormData) {
  const me = await requireSuperAdmin()
  const role = fd.get('role') === 'viewer' ? 'viewer' : 'approver'
  await db.update(clientMembers).set({ role }).where(and(eq(clientMembers.clientId, clientId), eq(clientMembers.userId, userId)))
  const u = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { id: true, username: true, name: true } })
  if (u) await audit(me, 'user.access_role', u, { clientId, access: role })
  done(`${base(await slugOf(clientId))}/access`, 'Access updated')
}
export async function removeMember(clientId: string, userId: string) {
  const me = await requireSuperAdmin()
  await db.delete(clientMembers).where(and(eq(clientMembers.clientId, clientId), eq(clientMembers.userId, userId)))
  const u = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { id: true, username: true, name: true } })
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId), columns: { name: true } })
  if (u) await audit(me, 'user.access_remove', u, { client: c?.name })
  done(`${base(await slugOf(clientId))}/access`, 'Portal access removed')
}

// ── onboarding steps
const obBack = async (clientId: string, from?: FormDataEntryValue | null) => (from === 'all' ? '/agency/onboarding' : `${base(await slugOf(clientId))}/onboarding`)

export async function startOnboarding(clientId: string) {
  await requireSuperAdmin()
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId) })
  if (!c) fail('/agency', 'Client not found.')
  const rows = ONBOARD_TEMPLATE.map((t, n) => ({ clientId, section: t.section, title: t.title, owner: t.owner, kind: t.kind ?? null, details: t.details || null, sort: (n + 1) * 10 }))
  await db.insert(onboardingSteps).values(rows)
  done(`${base(c!.slug)}/onboarding`, `${rows.length} onboarding steps added`)
}
export async function addStep(clientId: string, fd: FormData) {
  await requireSuperAdmin()
  const title = String(fd.get('title') || '').trim().slice(0, 200), back = await obBack(clientId)
  if (!title) fail(back, 'Name the step.')
  const [last] = await db.select({ sort: onboardingSteps.sort }).from(onboardingSteps).where(eq(onboardingSteps.clientId, clientId)).orderBy(desc(onboardingSteps.sort)).limit(1)
  const due = String(fd.get('due') || '')
  await db.insert(onboardingSteps).values({ clientId, title, owner: fd.get('owner') === 'client' ? 'client' : 'team', section: String(fd.get('section') || '').trim().slice(0, 80) || 'Getting started',
    details: String(fd.get('details') || '').trim().slice(0, 2000) || null, due: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null, sort: (last?.sort ?? 0) + 10 })
  done(back, 'Step added')
}
export async function updateStep(stepId: string, fd: FormData) {
  const me = await requireSuperAdmin()
  const step = await db.query.onboardingSteps.findFirst({ where: eq(onboardingSteps.id, stepId) })
  if (!step) fail('/agency/onboarding', 'Step not found.')
  const back = await obBack(step!.clientId, fd.get('from')), field = String(fd.get('field'))
  // ticking a client's access step means we've checked the connection works
  if (field === 'done') { const on = fd.get('done') === 'on'; await db.update(onboardingSteps).set({ doneAt: on ? new Date() : null, doneBy: on ? me.id : null, ...(on ? { teamNote: null } : {}) }).where(eq(onboardingSteps.id, stepId)) }
  // the access didn't work: back to the client, with what to fix (shown on their Access page)
  if (field === 'sendback') {
    const note = String(fd.get('note') || '').trim().slice(0, 1000)
    if (!note) fail(back, 'Say what didn’t work, so the client knows what to fix.')
    await db.update(onboardingSteps).set({ clientDoneAt: null, clientDoneBy: null, doneAt: null, doneBy: null, teamNote: note }).where(eq(onboardingSteps.id, stepId))
  }
  if (field === 'assignee') await db.update(onboardingSteps).set({ assigneeId: String(fd.get('assignee') || '') || null }).where(eq(onboardingSteps.id, stepId))
  if (field === 'due') { const d = String(fd.get('due') || ''); await db.update(onboardingSteps).set({ due: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null }).where(eq(onboardingSteps.id, stepId)) }
  if (field === 'remove') await db.delete(onboardingSteps).where(eq(onboardingSteps.id, stepId))
  done(back, field === 'remove' ? 'Step removed' : field === 'sendback' ? 'Sent back to the client' : 'Saved')
}
export async function finishOnboarding(dealId: string, slug: string) {
  await requireSuperAdmin()
  await db.update(pipelineDeals).set({ stage: 'active', onboardedOn: today(), updatedAt: new Date() }).where(eq(pipelineDeals.id, dealId))
  done(base(slug), 'Marked active: onboarding is closed')
}
